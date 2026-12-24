"""Exercise the installed release APK through Android accessibility nodes.

Only a disposable CI emulator and synthetic Guest data are supported. Screenshots
and timing establish native execution; this does not emulate TalkBack or a phone.
"""
import json
import os
import pathlib
import re
import sqlite3
import subprocess
import sys
import struct
import time
import xml.etree.ElementTree as ET
from adb_session import ensure_emulator_root
from tap_geometry import exposed_book_point, scroll_action
from input_readiness import keyboard_ready
PACKAGE=os.environ.get('FOLIO_ANDROID_PACKAGE','com.folio.reader.dev')
if PACKAGE not in ['com.folio.reader','com.folio.reader.dev']:
    raise ValueError('Only Folio packages on the disposable CI emulator are supported')
OUT=pathlib.Path(os.environ.get('FOLIO_ANDROID_EVIDENCE','/tmp/folio-android-evidence'));OUT.mkdir(parents=True,exist_ok=True)
def adb(*args,check=True):
    return subprocess.run(['adb',*args],check=check,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=40).stdout

def nodes():
    # A dump can fail without a nonzero exit status. Never read an older tree.
    adb('shell','rm','-f','/data/local/tmp/folio-window.xml')
    result=adb('shell','uiautomator','dump','/data/local/tmp/folio-window.xml')
    (OUT/'last-dump-result.txt').write_bytes(result)
    raw=adb('exec-out','cat','/data/local/tmp/folio-window.xml')
    (OUT/'last-window.xml').write_bytes(raw)
    return list(ET.fromstring(raw).iter('node'))

def find(label,timeout=25,contains=False,editor=False):
    until=time.monotonic()+timeout
    while time.monotonic()<until:
        try:
            for node in nodes():
                if editor and not node.get('class','').endswith('EditText'):continue
                values=[node.get('content-desc',''),node.get('text','')]
                if any(label in v if contains else label==v for v in values) and node.get('enabled')!='false':
                    return node
        except (ET.ParseError,subprocess.SubprocessError): pass
        time.sleep(.5)
    raise AssertionError('Visible accessible action missing: '+label)

def tap_node(node):
    box=list(map(int,re.findall(r'\d+',node.get('bounds',''))));assert len(box)==4
    adb('shell','input','tap',str((box[0]+box[2])//2),str((box[1]+box[3])//2))
    time.sleep(.4)

def tap(label,**kwargs): tap_node(find(label,**kwargs))
def reveal_library_book(label):
    # Accessibility bounds can include a cover underneath the floating tabs.
    # Scroll it clear of that overlay before choosing a physical tap coordinate.
    size=adb('shell','wm','size').decode()
    width,height=map(int,re.findall(r'(\d+)x(\d+)',size)[-1])
    box=[];tab_top=None
    for _ in range(5):
        try:node=find(label,contains=True,timeout=2)
        except AssertionError:node=None
        box=list(map(int,re.findall(r'\d+',node.get('bounds','')))) if node is not None else []
        tabs=[list(map(int,re.findall(r'\d+',item.get('bounds','')))) for item in nodes()
              if item.get('content-desc') in ['Library','Reading','Notebook','Profile']]
        tab_top=min((bounds[1] for bounds in tabs if len(bounds)==4 and bounds[1]>height*.5),default=None)
        point=exposed_book_point(box,width,height,tab_top) if len(box)==4 else None
        if point:
            return point
        adb('shell','input','swipe',str(width//2),str(int(height*.70)),
            str(width//2),str(int(height*.35)),'500')
        time.sleep(.5)
    raise AssertionError(f'Imported Library book has no exposed tap point: bounds={box}, tabs={tab_top}, screen={width}x{height}')
def screenshot(name): (OUT/(name+'.png')).write_bytes(adb('exec-out','screencap','-p'))
def memory_snapshot(name): (OUT/(name+'-memory.txt')).write_bytes(adb('shell','dumpsys','meminfo',PACKAGE))

def launch():
    result=adb('shell','am','start','-W','-n',PACKAGE+'/.MainActivity')
    with (OUT/'launch-timing.txt').open('ab') as f:f.write(result+b'\n')

def library_record(expected_bookmark=None, expected_title='Folio device journey'):
    # The emulator contains only the generated fixture; no account is signed in.
    dbdir=OUT/'synthetic-state';dbdir.mkdir(exist_ok=True)
    for name in ['RKStorage','RKStorage-wal','RKStorage-shm']:
        result=subprocess.run(['adb','pull',f'/data/data/{PACKAGE}/databases/{name}',str(dbdir/name)],capture_output=True,timeout=20)
        if result.returncode and name=='RKStorage': raise AssertionError('Native persisted Guest database not readable')
    c=sqlite3.connect(dbdir/'RKStorage')
    try:
        entries=list(c.execute('select key,value from catalystLocalStorage'))
        for key,value in entries:
            if key.endswith('.libraryArchive') or key.endswith(':libraryArchive'):
                archive=json.loads(value)
                book=next((b for b in archive.get('books',[]) if b['title']==expected_title),None)
                if book:
                    if expected_bookmark:
                        saved=[item for k,v in entries if k.endswith('.bookmarks') for item in json.loads(v)]
                        assert any(item.get('bookId')==expected_bookmark for item in saved), 'Saved bookmark did not survive process restart'
                    return book
    finally:c.close()
    raise AssertionError('Imported book is absent from acknowledged native storage')

def pause_snapshot(expected_bookmark=None):
    adb('shell','input','keyevent','KEYCODE_HOME');time.sleep(1.5)
    return library_record(expected_bookmark)

def focused_field(label,timeout=20):
    # View focus can precede Android's input-service handoff. Require the visible
    # keyboard to serve this app twice before sending the first text event.
    deadline=time.monotonic()+timeout;stable=0;ready=False
    while time.monotonic()<deadline:
        node=find(label,timeout=3,editor=True)
        ready=keyboard_ready(adb('shell','dumpsys','input_method').decode(errors='replace'),PACKAGE)
        if node.get('focused')=='true' and node.get('package')==PACKAGE and ready:
            stable+=1
            if stable>=2:
                # Exercise Android's keyboard event path without changing text,
                # then confirm the editor retained focus before sending characters.
                adb('shell','input','keyevent','KEYCODE_MOVE_END')
                current=find(label,timeout=3,editor=True)
                if current.get('focused')=='true' and current.get('text')==node.get('text'):
                    return current
                stable=0
        else:stable=0
        time.sleep(.3)
    raise AssertionError('Android editor/keyboard was not ready: '+json.dumps({'field':label,'focused':node.get('focused'),'keyboard_ready':ready}))

def field_text(label, expected, timeout=15):
    # Input delivery and React Native's controlled-value commit are asynchronous.
    # Send each keystroke only once, then observe fresh accessibility snapshots.
    deadline=time.monotonic()+timeout;last=None
    while time.monotonic()<deadline:
        try:
            last=find(label,timeout=3,editor=True)
            if last.get('text')==expected:return last
        except (AssertionError,subprocess.SubprocessError,ET.ParseError):pass
        time.sleep(.3)
    state=adb('shell','dumpsys','input_method').decode(errors='replace')
    (OUT/'failed-input-service.txt').write_text(state)
    window=adb('shell','dumpsys','window','windows').decode(errors='replace')
    diagnostic=[line.strip() for line in (state+'\n'+window).splitlines()
                if any(key in line for key in ['mInputShown','mServedConnecting','packageName=', 'mCurrentFocus=', 'mFocusedApp='])]
    raise AssertionError('Editor did not show the text sent once: '+json.dumps({'field':label,'expected':expected,'node':last.attrib if last is not None else None,'android':diagnostic})[:2200])

def type_text(label, text, existing='', masked=False):
    # A single `input text` command floods Fabric with hardware key events.
    # Type at a normal keyboard pace, sending every character exactly once.
    # Observe the first character before continuing; a dropped first event fails.
    # Wait for a prior Clear/delete to reach the native editor. Its accessible
    # text is the hint while empty; typing before that commit can erase new text.
    node=find(label,editor=True)
    field_text(label,existing or node.get('hint',''))
    for index,char in enumerate(text):
        adb('shell','input','text','%s' if char==' ' else char)
        if index==0 and not masked:field_text(label,existing+char)
        else:time.sleep(.10)
    if not masked:field_text(label,existing+text)

def check_library_search():
    field='Search Library by title or author'
    book='Folio device journey by Folio test fixture.'
    tap('Search Library');tap(field);focused_field(field)
    type_text(field,'Folio')
    type_text(field,' device',existing='Folio')
    find(book,contains=True)
    tap('Clear Library search');type_text(field,'zzzzmissingbook')
    find('No books match this search and filter. Try another title or author.')
    tap('Clear Library search');type_text(field,'Folio test fixture')
    normal=list(map(int,re.findall(r'\d+',find(book,contains=True).get('bounds',''))))
    tap('3-column grid')
    dense=list(map(int,re.findall(r'\d+',find(book,contains=True).get('bounds',''))))
    assert dense[2]-dense[0]<normal[2]-normal[0], 'Three columns did not make Library cards smaller'
    assert find(field).get('text')=='Folio test fixture', 'Changing columns reset the author search'
    screenshot('02b-library-search-three-columns')
    tap('2-column grid');tap('Hide Library search')

def check_free_books_controls():
    tap('Browse books');tap('Open book filters',contains=True)
    assert find('Book language: English').get('selected')=='true', 'Browse must default to English'
    tap_scrolled('Book language: French')
    assert find('Book language: French').get('selected')=='true', 'Language draft was not selected'
    tap('Show books');tap('Open book filters',contains=True)
    tap_scrolled('Book language: English');tap('Show books')
    field='Search books by title or author'
    tap(field);focused_field(field);type_text(field,'shelley')
    tap('Open book filters',contains=True);tap_scrolled('Sort books by Most popular')
    assert find('Sort books by Most popular').get('selected')=='true', 'Most popular was not selected'
    tap('Show books');tap('Open book filters',contains=True);tap_scrolled('Sort books by Title');tap('Show books')
    field_text(field,'shelley')
    tap('Open book filters',contains=True);find('All subjects');tap('Close book filters')
    field_text(field,'shelley')
    tap('Open book filters',contains=True);tap_scrolled('3-column grid');tap('Show books')
    assert find(field).get('text')=='shelley', 'Changing free-book columns reset the search'
    screenshot('02c-free-books-layout')
    tap('Open book filters',contains=True);tap_scrolled('2-column grid');tap('Show books');tap('Back to library')

def tap_google_books_source():
    size=adb('shell','wm','size').decode()
    width,height=map(int,re.findall(r'(\d+)x(\d+)',size)[-1])
    first=find('Project Gutenberg')
    box=list(map(int,re.findall(r'\d+',first.get('bounds',''))));y=(box[1]+box[3])//2
    for _ in range(5):
        try:
            target=find('Google Books',timeout=2)
            bounds=list(map(int,re.findall(r'\d+',target.get('bounds',''))))
            if len(bounds)==4 and bounds[2]-bounds[0]>30 and 0<(bounds[0]+bounds[2])//2<width:
                tap_node(target);return
        except AssertionError:pass
        adb('shell','input','swipe',str(int(width*.85)),str(y),str(int(width*.15)),str(y),'350');time.sleep(.4)
    raise AssertionError('Google Books source chip was not reachable')

def check_google_books_key():
    # This is a synthetic, nonfunctional key. The test does not authenticate
    # with Google or claim successful provider search/download behavior.
    tap('Browse books');tap_google_books_source();tap('Google Books setup')
    field='Google Books API key';tap(field);focused_field(field)
    type_text(field,'folio-test-key-01234567890123456789',masked=True)
    adb('shell','input','keyevent','KEYCODE_BACK');tap('Save Google Books key')
    find('Google Books key saved',contains=True);tap('Back to library')
    adb('shell','am','force-stop',PACKAGE);launch();find('Folio Library')
    tap('Browse books');tap_google_books_source();tap('Google Books setup')
    find('A key is saved on this device.',contains=True)
    screenshot('02d-google-books-key-after-restart')
    tap('Remove Google Books key');find('Connect Google Books')
    screenshot('02e-google-books-key-removed');tap('Back to library')

def check_book_completion():
    point=reveal_library_book('Folio device journey by Folio test fixture.');adb('shell','input','tap',*map(str,point));time.sleep(.4)
    tap('Mark book as finished');find('Mark book as reading')
    tap('Back to Library');tap('Finished');find('Folio device journey by Folio test fixture.',contains=True)
    tap('All Books');find('1 book finished this year')
    assert not any('Resume Folio device journey' in node.get('content-desc','') for node in nodes()), 'Finished book remains in Continue reading'
    finished=pause_snapshot();assert finished.get('isFinished') is True and finished.get('progressPercent')==100 and finished.get('completedAt'), 'Finished state was not durably acknowledged'
    adb('shell','am','force-stop',PACKAGE);launch();find('Folio Library');tap('Finished');find('Folio device journey by Folio test fixture.',contains=True)
    screenshot('10-finished-book-after-restart')
    point=reveal_library_book('Folio device journey by Folio test fixture.');adb('shell','input','tap',*map(str,point));time.sleep(.4)
    tap('Mark book as reading');find('Mark book as finished');tap('Back to Library');tap('Reading');find('Folio device journey by Folio test fixture.',contains=True)
    screenshot('11-book-marked-reading-again')
    returned=pause_snapshot();assert returned.get('isFinished') is False, 'Return to Reading did not persist'
    launch();find('Folio Library');tap('All Books')
    (OUT/'completion-check.json').write_text(json.dumps({'passed':True,'checks':['Finished membership','Continue Reading exclusion','annual count','completion restart persistence','return to Reading persisted']},indent=2))

def replace_editor_text(label, text):
    tap_node(find(label,editor=True));field=focused_field(label)
    old=field.get('text','')
    adb('shell','input','keyevent','KEYCODE_MOVE_END')
    if old: adb('shell','input','keyevent',*(['KEYCODE_DEL']*len(old)))
    # Android exposes the placeholder as accessible text for an empty EditText.
    # Verify the complete replacement below rather than expecting an empty node.
    type_text(label,text)

def tap_scrolled(label):
    width,height=map(int,re.findall(r'(\d+)x(\d+)',adb('shell','wm','size').decode())[-1])
    bounds=[];viewport=[]
    for _ in range(7):
        snapshot=nodes()
        box=lambda node:list(map(int,re.findall(r'\d+',node.get('bounds',''))))
        target=next((node for node in snapshot if label in [node.get('content-desc'),node.get('text')] and node.get('enabled')!='false'),None)
        bounds=box(target) if target is not None else []
        tabs=[box(node) for node in snapshot if node.get('content-desc') in ['Library','Reading','Notebook','Profile']]
        tab_top=min((b[1] for b in tabs if len(b)==4 and b[1]>height*.5),default=None)
        scrolls=[box(node) for node in snapshot if node.get('scrollable')=='true']
        scrolls=[b for b in scrolls if len(b)==4 and b[2]>b[0] and b[3]-b[1]>height*.15]
        viewport=max(scrolls,key=lambda b:(b[2]-b[0])*(b[3]-b[1]),default=[0,int(height*.10),width,int(height*.96)])
        point,gesture=scroll_action(bounds,viewport,width,height,tab_top)
        if point:
            adb('shell','input','tap',*map(str,point));time.sleep(.4);return
        adb('shell','input','swipe',*map(str,gesture),'450');time.sleep(.4)
    raise AssertionError(f'Scroll did not expose action: {label}; bounds={bounds}, viewport={viewport}')

def check_book_editor():
    original=library_record()
    point=reveal_library_book('Folio device journey by Folio test fixture.')
    adb('shell','input','tap',*map(str,point));time.sleep(.4)
    tap('Book actions');tap('Edit book Folio device journey')
    replace_editor_text('Book title','Edited Folio journey')
    adb('shell','input','keyevent','KEYCODE_BACK')
    replace_editor_text('Book author','Edited Folio author')
    adb('shell','input','keyevent','KEYCODE_BACK')
    tap_scrolled('Typographic cover');tap_scrolled('sage cover color');screenshot('12-edited-book-preview')
    tap('Save book changes')
    # Two newer incoming books can put the edited row below the fold.
    reveal_library_book('Edited Folio journey by Edited Folio author.')
    adb('shell','am','force-stop',PACKAGE);launch();find('Folio Library')
    reveal_library_book('Edited Folio journey by Edited Folio author.')
    edited=library_record(expected_title='Edited Folio journey')
    assert edited['id']==original['id'] and edited['author']=='Edited Folio author', 'Metadata edit changed book identity or lost the author'
    assert edited['currentPage']==original['currentPage'] and edited.get('readingPosition')==original.get('readingPosition'), 'Editing metadata changed reading progress'
    assert edited.get('documentFingerprint')==original.get('documentFingerprint'), 'Editing metadata changed the source edition'
    assert edited.get('coverStyle')=='typographic' and edited.get('coverTint')=='sage', 'Combined cover edit did not survive restart'
    screenshot('13-edited-book-after-restart')
    point=reveal_library_book('Edited Folio journey by Edited Folio author.')
    adb('shell','input','tap',*map(str,point));time.sleep(.4);tap('Book actions');tap('Edit book Edited Folio journey')
    replace_editor_text('Book title','Folio device journey')
    adb('shell','input','keyevent','KEYCODE_BACK')
    replace_editor_text('Book author','Folio test fixture')
    adb('shell','input','keyevent','KEYCODE_BACK');tap_scrolled('Illustrated cover');tap('Save book changes')
    reveal_library_book('Folio device journey by Folio test fixture.')
    (OUT/'book-editor-check.json').write_text(json.dumps({'passed':True,'checks':['title and author edit','combined cover save','process restart persistence','same book identity and reading position']},indent=2))

def native_library_books():
    library_record()  # Refresh the disposable native database snapshot.
    db=sqlite3.connect(OUT/'synthetic-state'/'RKStorage')
    try:
        for key,value in db.execute('select key,value from catalystLocalStorage'):
            if key.endswith('.libraryArchive') or key.endswith(':libraryArchive'):
                return json.loads(value)['books']
    finally:db.close()
    raise AssertionError('Native Library archive missing')

def send_epub(filename, action, cold=False):
    # Root/system cannot issue URI grants, and a fabricated document intent is
    # not a user handoff. Files owns document access and grants it through its UI.
    if cold:adb('shell','am','force-stop',PACKAGE)
    adb('shell','am','start','-W','-a','android.intent.action.VIEW',
        '-d','content://com.android.externalstorage.documents/root/primary',
        '-t','vnd.android.document/root')
    try:find(filename,timeout=5)
    except AssertionError:
        try:tap('Show roots',timeout=3)
        except AssertionError:tap('Show navigation drawer',timeout=3)
        tap('Downloads');find(filename,timeout=15)
    if action=='SEND':
        box=list(map(int,re.findall(r'\d+',find(filename).get('bounds',''))))
        x,y=(box[0]+box[2])//2,(box[1]+box[3])//2
        adb('shell','input','swipe',str(x),str(y),str(x),str(y),'700')
        tap('Share',contains=True)
    else:tap(filename)
    app_name='Folio Dev' if PACKAGE.endswith('.dev') else 'Folio'
    try:
        tap(app_name,timeout=5)
        if action=='VIEW':
            try:tap('Just once',timeout=3)
            except AssertionError:pass  # A single installed handler opens directly.
    except AssertionError:pass  # Open may resolve directly without a chooser.
    permissions=adb('shell','dumpsys','activity','permissions',check=False).decode(errors='replace').splitlines()
    grants=[]
    for index,line in enumerate(permissions):
        if 'targetPkg='+PACKAGE in line:grants+=permissions[max(0,index-1):index+2]
    (OUT/'incoming-intent-debug.json').write_text(json.dumps({'sender':'Android Files','action':action,'file':filename,'grants':grants},indent=2))

def check_incoming_epubs():
    original=library_record()
    names=['incoming-first.epub','incoming-second.epub']
    titles=['Incoming first','Incoming second']
    for name,title in zip(names,titles):
        destination=OUT/name
        subprocess.run([sys.executable,str(pathlib.Path(__file__).with_name('make-smoke-epub.py')),str(destination),title,'Handoff fixtures'],check=True)
        adb('push',str(destination),'/sdcard/Download/'+name)
    send_epub(names[0],'VIEW')
    find('Read Incoming first',timeout=60)
    first=library_record(expected_title=titles[0]);screenshot('15-incoming-warm-view')
    send_epub(names[1],'SEND',cold=True)
    find('Read Incoming second',timeout=60)
    second=library_record(expected_title=titles[1]);screenshot('16-incoming-cold-share')
    send_epub(names[0],'SEND')
    find('This EPUB is already in your Library.',contains=True,timeout=60)
    find('Read Incoming first',timeout=30)
    books=native_library_books()
    assert len(books)==3 and all(sum(book['title']==title for book in books)==1 for title in titles), 'File handoff added duplicate Library entries'
    assert library_record(expected_title=titles[0])['id']==first['id'], 'Duplicate sharing changed the book identity'
    for name in names:adb('shell','test','-s','/sdcard/Download/'+name)
    after=library_record()
    assert after.get('readingPosition')==original.get('readingPosition'), 'Incoming imports changed another book position'
    assert first['documentFingerprint']!=second['documentFingerprint'], 'Distinct incoming EPUB metadata was merged'
    tap('Back to Library')
    (OUT/'incoming-check.json').write_text(json.dumps({'passed':True,'checks':['warm Files Open registration and import','cold Files Share and import','same-byte duplicate suppression','download originals retained','other book position retained']},indent=2))

def reader_colors(theme, surface, selected, ink, muted):
    deadline=time.monotonic()+20;last=None
    while time.monotonic()<deadline:
        inactive=find('Pages reading mode');active=find('Scroll reading mode')
        title=find('Folio device journey')
        footer=next(node for node in nodes() if node.get('text','').startswith('Loc '))
        raw=adb('exec-out','screencap')
        width,height,fmt=struct.unpack('<III',raw[:12]);assert fmt in [1,2], 'Unsupported raw screenshot format'
        offset=len(raw)-width*height*4;assert 0<offset<=64, 'Raw screenshot dimensions do not match'
        def bounds(node):return list(map(int,re.findall(r'\d+',node.get('bounds',''))))
        def pixel(x,y):return tuple(raw[offset+(y*width+x)*4:offset+(y*width+x)*4+3])
        def bg(node):
            x1,y1,x2,y2=bounds(node);return pixel(x1+8,(y1+y2)//2)
        def has_ink(node,color):
            x1,y1,x2,y2=bounds(node);count=0
            for y in range(max(0,y1),min(height,y2),2):
                for x in range(max(0,x1),min(width,x2),2):
                    if max(abs(a-b) for a,b in zip(pixel(x,y),color))<=3:count+=1
            return count>=3
        x1,y1,x2,y2=bounds(active)
        face_rows=sum(max(abs(a-b) for a,b in zip(pixel(x1+8,y),selected))<=3 for y in range(y1,y2))
        last={'inactive':bg(inactive),'selected':bg(active),'titleInk':has_ink(title,ink),'footerInk':has_ink(footer,muted),'touchHeight':y2-y1,'selectedFaceHeight':face_rows}
        compact=0<face_rows<(y2-y1)*.85
        if all(max(abs(a-b) for a,b in zip(last[key],color))<=3 for key,color in [('inactive',surface),('selected',selected)]) and last['titleInk'] and last['footerInk'] and compact:
            screenshot('14-theme-'+theme);return last
        time.sleep(.4)
    raise AssertionError('Reader chrome did not follow '+theme+': '+json.dumps(last))

def set_theme(name):
    tap('Profile');tap('Settings');tap('Themes');tap(name+' page theme');tap_scrolled('Keep Changes')

def check_reader_themes():
    point=reveal_library_book('Folio device journey by Folio test fixture.')
    adb('shell','input','tap',*map(str,point));time.sleep(.4);tap('Read Folio device journey');find('Scroll reading mode')
    tap('Contents');find('Trust the passage');tap('Trust the passage');find('Scroll reading mode')
    assert not any(re.fullmatch(r'CHAPTER \d+',node.get('text','')) for node in nodes()), 'Reader injected a chapter ordinal absent from the EPUB'
    (OUT/'chapter-check.json').write_text(json.dumps({'passed':True,'checks':['original heading in Contents','source heading destination','no invented chapter label']},indent=2))
    tap('Back to Library');set_theme('Charcoal');tap('Reading');find('Scroll reading mode');time.sleep(.6)
    charcoal=reader_colors('charcoal',(57,56,51),(137,52,20),(244,240,233),(183,176,165))
    tap('Back to Library');set_theme('Sepia');tap('Reading');find('Scroll reading mode');time.sleep(.6)
    sepia=reader_colors('sepia',(234,220,197),(168,75,41),(60,42,30),(120,103,84))
    tap('Back to Library');set_theme('Parchment');tap('Library')
    (OUT/'theme-check.json').write_text(json.dumps({'passed':True,'charcoal':charcoal,'sepia':sepia},indent=2))

def show_library_shelf():
    # Reset the saved filter/query through the real UI, without injecting text.
    # Search typing is exercised separately in check_library_search; recovery
    # checks should not depend on another IME handoff after each cold restart.
    tap('Search Library')
    tap('Hide Library search')

def check_reimport_removal():
    # Seed only synthetic metadata in the disposable emulator's Guest space.
    # All removals go through the installed app, its confirmation, and journal.
    tap('Back to Library');before=library_record()
    adb('shell','am','force-stop',PACKAGE);library_record()
    device_db=f'/data/data/{PACKAGE}/databases/RKStorage'
    owner=adb('shell','stat','-c','%u:%g',device_db).decode().strip()
    dbfile=OUT/'synthetic-state'/'RKStorage'
    names=['Recovery fixture one','Recovery fixture two']
    entries=[{'id':json.dumps([name.lower(),'folio fixture'],separators=(',',':')),'title':name,'author':'Folio fixture','reason':'Synthetic missing EPUB'} for name in names]
    db=sqlite3.connect(dbfile)
    try:
        keys=[key for key, in db.execute('select key from catalystLocalStorage') if key.endswith('.libraryRecoveryBooks')]
        assert len(keys)==1 and '%3Aguest.' in keys[0], 'Recovery fixture requires one disposable Guest reading space'
        key=keys[0]
        existing=json.loads(db.execute('select value from catalystLocalStorage where key=?',(key,)).fetchone()[0])
        assert existing==[], 'Do not replace an existing re-import list'
        db.execute('update catalystLocalStorage set value=? where key=?',(json.dumps(entries),key));db.commit()
        db.execute('pragma wal_checkpoint(TRUNCATE)')
    finally:db.close()
    adb('shell','rm','-f',device_db+'-wal',device_db+'-shm')
    adb('push',str(dbfile),device_db);adb('shell','chown',owner,device_db);adb('shell','chmod','600',device_db)
    launch();find('Folio Library');show_library_shelf()
    tap_scrolled('Remove re-import entry '+names[0]);tap('Remove '+names[0]+' from Library');find('Book removed.');find('Folio Library')
    # Confirm durable removal before selecting the second entry after restart.
    adb('shell','am','force-stop',PACKAGE);launch();find('Folio Library');library_record()
    db=sqlite3.connect(dbfile)
    try:saved=json.loads(db.execute('select value from catalystLocalStorage where key=?',(key,)).fetchone()[0])
    finally:db.close()
    assert saved==entries[1:], 'Single re-import removal did not survive restarting Folio'
    show_library_shelf()
    x,y=reveal_library_book('Re-import '+names[1]+' from a local file')
    adb('shell','input','swipe',str(x),str(y),str(x),str(y),'650')
    tap('Remove 1 selected book');tap('Remove '+names[1]+' from Library');find('Book removed.');find('Folio Library')
    adb('shell','am','force-stop',PACKAGE);launch();find('Folio Library');after=library_record()
    db=sqlite3.connect(dbfile)
    try:saved=json.loads(db.execute('select value from catalystLocalStorage where key=?',(key,)).fetchone()[0])
    finally:db.close()
    assert saved==[], 'Selected re-import entry returned after restarting Folio'
    assert after['id']==before['id'] and after.get('readingPosition')==before.get('readingPosition'), 'Re-import removal changed an unselected book'
    tap('Notebook');find('A synthetic reflection',contains=True);screenshot('16-reimport-removal-preserved-notes')
    (OUT/'reimport-removal-check.json').write_text(json.dumps({'passed':True,'checks':['direct re-import removal','re-import long-press selection','JSON recovery identifiers','single and selected removals survive restart','unselected source position and note retained']},indent=2))

def run():
    ensure_emulator_root()
    launch();find('Folio Library',timeout=60)
    summary=[find(label) for label in ['Today’s reading','0 day streak','0 books finished this year']]
    boxes=[list(map(int,re.findall(r'\d+',node.get('bounds','')))) for node in summary]
    assert all(len(box)==4 for box in boxes), 'Reading summary has no measured native bounds'
    title,streak,finished=boxes
    assert title[0]<streak[0]<finished[0], 'Reading summary counters must sit to the right of the reading time'
    assert all(min(title[3],box[3])>max(title[1],box[1]) for box in [streak,finished]), 'Reading summary is not a compact single row'
    (OUT/'reading-summary-layout.json').write_text(json.dumps({'fontScale':1,'title':title,'streak':streak,'finished':finished},indent=2))
    tap('Library bookmarks, 0 saved');find('No bookmarks yet.');tap('Close bookmarks')
    screenshot('01-empty-library')
    adb('shell','settings','put','system','font_scale','1.5');time.sleep(1)
    find('Today’s reading');find('0 books finished this year');screenshot('01b-large-text-reading-summary')
    adb('shell','settings','put','system','font_scale','1.0');time.sleep(1)
    tap('Import file')
    # Recent files often already contains the pushed EPUB. Only navigate roots
    # if it is not visible; Android DocumentsUI varies across system images.
    try:tap('folio-device-journey.epub',timeout=15)
    except AssertionError:
        try:tap('Show roots',timeout=3)
        except AssertionError:
            try:tap('Show navigation drawer',timeout=3)
            except AssertionError:pass
        tap('Downloads')
        tap('folio-device-journey.epub')
    try:find('Folio device journey by Folio test fixture.',contains=True,timeout=15)
    except AssertionError:
        # DocumentsUI can expose a filename before the card accepts selection.
        # Retry only while that same picker is still visible, never in Folio.
        if not any('documentsui' in node.get('package','') for node in nodes()):raise
        tap('folio-device-journey.epub');find('Folio device journey by Folio test fixture.',contains=True,timeout=45)
    check_reader_themes()
    check_incoming_epubs()
    check_book_completion()
    check_book_editor()
    check_library_search()
    check_free_books_controls()
    check_google_books_key()
    book_point=reveal_library_book('Folio device journey by Folio test fixture.')
    screenshot('02-imported-library');memory_snapshot('02-imported-library')
    adb('shell','input','tap',*map(str,book_point));time.sleep(.4)
    tap('Read Folio device journey')
    find('Scroll reading mode');find('Circle on warm paper');screenshot('03-rich-reader');memory_snapshot('03-rich-reader')
    tap('Save bookmark for this passage')
    find('Remove bookmark from this passage')
    # A real native list scroll produces a source word anchor plus same-layout pixels.
    adb('shell','input','swipe','500','1700','500','650','700');time.sleep(1)
    before=pause_snapshot();assert before.get('readingPosition',{}).get('anchor'), 'Scroll did not persist an edition-specific source anchor'
    launch();tap('Back to Library');tap('Resume Folio device journey by Folio test fixture')
    find('Scroll reading mode');screenshot('04-reopened-reader')
    reopened=pause_snapshot()
    assert before['readingPosition']==reopened['readingPosition'], 'Closing and reopening rewound the saved source position'
    # The workflow runs on a disposable Android emulator. Restore its
    # network even when an assertion fails.
    adb('shell','cmd','connectivity','airplane-mode','enable')
    adb('shell','svc','wifi','disable')
    try:
        assert adb('shell','settings','get','global','airplane_mode_on').strip()==b'1'
        adb('shell','am','force-stop',PACKAGE);launch();find('Folio Library')
        tap('Resume Folio device journey by Folio test fixture');find('Scroll reading mode');screenshot('05-process-restart')
        restarted=pause_snapshot(before['id']);assert reopened['readingPosition']==restarted['readingPosition'], 'Restart changed the saved source position'
    finally:
        adb('shell','cmd','connectivity','airplane-mode','disable')
        adb('shell','svc','wifi','enable')
    launch();tap('Contents');tap('Trust the passage');find('Scroll reading mode')
    short_passage=find('Yes.',contains=True)
    x1,y1,x2,y2=map(int,re.findall(r'\d+',short_passage.get('bounds','')))
    x,y=str((x1+x2)//2),str((y1+y2)//2)
    adb('shell','input','swipe',x,y,x,y,'800')
    tap('Select entire passage');tap('Note');tap('Reflection note');type_text('Reflection note','A synthetic reflection')
    adb('shell','input','keyevent','KEYCODE_BACK');tap('Save reflection note')
    tap('Back to Library');tap('Notebook')
    find('A synthetic reflection',contains=True);screenshot('06-saved-reflection')
    adb('shell','settings','put','system','font_scale','1.5');time.sleep(1)
    screenshot('07-large-text-notebook')
    adb('shell','settings','put','system','font_scale','1.0')
    adb('shell','am','force-stop',PACKAGE);launch();find('Folio Library');tap('Notebook');find('A synthetic reflection',contains=True)
    screenshot('08-reflection-after-restart')
    tap('Search Archive');tap('Search saved books, quotes, notes and vocabulary')
    type_text('Search saved books, quotes, notes and vocabulary','Folio')
    find('Open book details for Folio device journey by Folio test fixture')
    screenshot('09-archive-search-results')
    tap('Open book details for Folio device journey by Folio test fixture');find('Read Folio device journey')
    check_reimport_removal()
    (OUT/'result.json').write_text(json.dumps({'passed':True,'checks':['combined Library reading summary and large-text capture','Library bookmark chip opens saved passages','native import','Library title/author search and typing focus','Library missing-result recovery','two/three-column grid with search retained','free-books English default, language filter, Most popular, search and column controls','encrypted synthetic Google Books key save, process restart and removal','rich reader render','bookmark persistence control','scroll close/reopen position','process restart position','reflection creation and restart','large text rendering capture','global archive book results and navigation','finished filter and Continue Reading exclusion','finished status and annual count survive restart','explicit return to Reading','title and author editing with cover changes across restart','native reader palette pixels after theme changes','warm VIEW and cold SEND EPUB imports','incoming duplicate suppression','single and selected re-import removal persists across restart'],'talkback':'requires phone testing','book':before['id']},indent=2))
try:run()
except Exception as error:
    try:
        snapshot=nodes()
        labels=[node.get('content-desc') or node.get('text') for node in snapshot]
        inputs=[node.attrib for node in snapshot if node.get('class','').endswith('EditText')]
        runtime=adb('logcat','-d','-v','brief','ReactNativeJS:V','AndroidRuntime:E','*:S',check=False).decode(errors='replace')[-2200:]
        completion=json.loads((OUT/'completion-check.json').read_text()) if (OUT/'completion-check.json').exists() else None
        editor=json.loads((OUT/'book-editor-check.json').read_text()) if (OUT/'book-editor-check.json').exists() else None
        incoming=json.loads((OUT/'incoming-check.json').read_text()) if (OUT/'incoming-check.json').exists() else None
        themes=json.loads((OUT/'theme-check.json').read_text()) if (OUT/'theme-check.json').exists() else None
        chapters=json.loads((OUT/'chapter-check.json').read_text()) if (OUT/'chapter-check.json').exists() else None
        handoff=json.loads((OUT/'incoming-intent-debug.json').read_text()) if (OUT/'incoming-intent-debug.json').exists() else None
        detail=str(error)
        if isinstance(error,subprocess.CalledProcessError):detail+=' '+(error.stderr or b'').decode(errors='replace')[-1800:]
        message=json.dumps({'error':detail,'completion':completion,'editor':editor,'themes':themes,'chapters':chapters,'incoming':incoming,'handoff':handoff,'inputs':inputs,'runtime':runtime,'visible':[label for label in labels if label]},ensure_ascii=True)[:3800]
        print('::error title=Android reading journey failed::'+message.replace('%','%25').replace('\r','%0D').replace('\n','%0A'),flush=True)
    except Exception:pass
    try:screenshot('failure')
    except Exception:pass
    raise
finally:
    (OUT/'logcat.txt').write_bytes(adb('logcat','-d','-t','2000',check=False))
    # Raw Guest SQLite is diagnostic input only; publish the results and screens.
    import shutil
    shutil.rmtree(OUT/'synthetic-state',ignore_errors=True)

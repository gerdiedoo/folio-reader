const assert = require('node:assert/strict');
const { test } = require('node:test');
const { loadTypeScript: load } = require('./loadTypeScript.cjs');
const status = load('./src/lib/bookStatus.ts');
const { browseLibrary, continueReadingBook } = load('./src/lib/libraryBrowser.ts');
const { applyReadingPosition } = load('./src/lib/readingPosition.ts');
const { createBookDownloads, readDownloadJobs } = load('./src/lib/bookDownloads.ts');
const { reviewCard, isReviewDue } = load('./src/lib/vocabularyReview.ts');
const { sentenceRange } = load('./src/lib/passageSelection.ts');
const { checkedBooks, rememberCheckedEditions } = load('./src/lib/checkedEditions.ts');
const { readingUpgrade } = load('./src/lib/readingUpgrade.ts');
const { createLibraryStore, readingFields } = load('./src/lib/libraryStore.ts');
const book = (patch={}) => ({id:'book',title:'Book',author:'Author',coverUrl:'',coverAlt:'',lastOpened:'2026-11-28T00:00:00Z',currentPage:10,totalPages:10,progressPercent:100,currentChapter:'1',minutesLeft:0,...patch});
const page = (text='A unique saved passage.',index=1) => ({dropCap:'',paragraph1:text,paragraph2Lead:'',highlightedText:'',paragraph2Rest:'',pageNumber:index,chapterTitle:'One',chapterNumber:'1',locNumber:index,source:{version:1,edition:'a'.repeat(64),href:'body.xhtml',paths:[`body/${index}`]}});
const item = (id='gutenberg-1') => ({id,source:'gutenberg',title:'Book',author:'Author',coverUrl:'',epubUrl:'https://www.gutenberg.org/book.epub',subjects:[],downloads:0});
const flush = () => new Promise(resolve=>setImmediate(resolve));
async function until(check) { for(let i=0;i<60;i++){if(check())return;await flush();} assert.fail('Operation did not settle'); }
function storage() { let value=null; return {storageKey:key=>`test:${key}`,loadJSONStrict:async()=>structuredClone(value),saveJSONStrict:async(_key,next)=>{value=structuredClone(next);}}; }

test('legacy 100% books enter Finished and leave Continue Reading; explicit re-reading stays readable',()=>{
 const old=book(); assert.equal(status.isBookFinished(old),true);
 assert.equal(browseLibrary([old],[],'','finished','recent',new Set(['book'])).books.length,1);
 assert.equal(continueReadingBook([old],new Set(['book'])),undefined);
 const reread=status.finishBook(old,false); assert.equal(status.isBookFinished(reread),false); assert.equal(reread.progressPercent,99);
 assert.equal(continueReadingBook([reread],new Set(['book'])).id,'book');
});
test('opening the last passage does not prematurely claim completion and finishing is idempotent',()=>{
 const at='2026-11-28T12:00:00Z', reading=applyReadingPosition(book({progressPercent:80,isFinished:false}),page('one two three four',10),10,{pageNumber:10,wordOffset:0},at);
 assert.ok(reading.progressPercent<100); assert.equal(reading.isFinished,false);
 const finished=status.finishBook(reading,true,at); assert.equal(finished.progressPercent,100); assert.equal(finished.minutesLeft,0);
 assert.equal(status.finishBook(finished,true,'2027-01-01').completedAt,at); assert.equal(status.finishedThisYear([finished],new Date(at)),1);
 assert.equal(status.finishedThisYear([finished],new Date('2027-01-01')),0);
});
test('Recent ordering persists across a fresh browse and keeps Last read separate from added date',()=>{
 const imported=book({id:'new',addedAt:'2026-11-28T12:00:00Z',lastOpened:'Not yet read',progressPercent:0,currentPage:1});
 const read=book({id:'read',isFinished:false,progressPercent:40,lastOpened:'2026-11-27T00:00:00Z'});
 for(let i=0;i<2;i++) assert.equal(browseLibrary(JSON.parse(JSON.stringify([read,imported])),[],'','all','recent',new Set(['read','new'])).books[0].id,'new');
 assert.equal(continueReadingBook([read,imported],new Set(['read','new'])).id,'read');
});
test('a delayed reading-position save cannot undo an acknowledged finished status',async()=>{
 let value={version:1,books:[book({isFinished:false,progressPercent:80})],removedBookIds:[],pendingFileRemovals:[]};
 const store=createLibraryStore({storageKey:key=>`completion:${key}`,loadJSONEntryStrict:async()=>({present:true,value}),saveJSONStrict:async(_key,next)=>{value=next;}});
 const stale=book({isFinished:false,progressPercent:90});
 await store.patch('book',{isFinished:true,completedAt:'2026-11-28T00:00:00Z'});
 await store.patch('book',readingFields(stale));
 assert.equal((await store.load()).books[0].isFinished,true); assert.equal((await store.load()).books[0].progressPercent,100);
});
test('scheduled reviews become due, extend successful intervals and bring forgotten cards back soon',()=>{
 const now=Date.parse('2026-11-28T00:00:00Z'), card={id:'v',masteryLevel:1};
 assert.equal(isReviewDue(card,now),true);
 const good=reviewCard(card,3,now); assert.equal(good.reviewIntervalDays,1); assert.equal(isReviewDue(good,now),false); assert.equal(isReviewDue(good,now+86400000),true);
 const next=reviewCard(good,3,now+86400000); assert.equal(next.reviewIntervalDays,2); assert.equal(next.reviewCount,2);
 const forgotten=reviewCard(next,1,now); assert.equal(Date.parse(forgotten.nextReviewAt)-now,600000);
 assert.throws(()=>reviewCard(card,0,now));
});
test('sentence selection retains punctuation and supports empty passages and closing quotation marks',()=>{
 assert.deepEqual(sentenceRange(['“Yes.”','A','second','sentence!','End.'],2),{a:1,b:3});
 assert.deepEqual(sentenceRange(['One.','Two?'],0),{a:0,b:0}); assert.equal(sentenceRange([],0),null);
});

function downloads(overrides={}) {
 let saved=[], commits=[], cleans=[], events=[], current=[];
 const owned=new Set(); let changed=()=>{};
 const deps={load:async()=>saved,save:async jobs=>{saved=structuredClone(jobs);events.push('persist');},download:async()=>{events.push('download');return 'file:///cache.epub';},parse:async()=>({book:book({id:'new'}),pages:[page()]}),commit:async b=>{commits.push(b);owned.add(b.id);},remember:async()=>{},hasBook:id=>owned.has(id),clean:uri=>cleans.push(uri),discard:()=>{},...overrides};
 const manager=createBookDownloads(deps);
 return {manager,deps,owned,commits,cleans,events,start:()=>manager.start(jobs=>{current=jobs;changed(jobs);}),jobs:()=>current,saved:()=>saved,onChange:fn=>{changed=fn;}};
}
test('downloads are persisted before transfer and continue without any Browse subscriber',async()=>{
 const f=downloads(); await f.start(); await f.manager.enqueue(item()); await until(()=>f.jobs()[0]?.state==='added');
 assert.ok(f.events.indexOf('persist')<f.events.indexOf('download')); assert.equal(f.commits.length,1); assert.equal(f.saved()[0].bookId,'new'); assert.deepEqual(f.cleans,['file:///cache.epub']);f.manager.stop();
});
test('a durable queue processes sequentially and deduplicates concurrent taps',async()=>{
 let finish; const f=downloads({download:()=>new Promise(done=>{finish=done;})});await f.start();await Promise.all([f.manager.enqueue(item()),f.manager.enqueue(item())]);await until(()=>finish);
 await f.manager.enqueue(item('gutenberg-2'));assert.equal(f.jobs().length,2);assert.equal(f.jobs().filter(job=>job.state==='downloading').length,1);
 finish('file:///one.epub');await until(()=>f.jobs()[0].state==='added');f.manager.stop();
});
test('cancellation suppresses a late transfer and preserves a retryable queue entry',async()=>{
 let finish;const f=downloads({download:()=>new Promise(done=>{finish=done;})});await f.start();await f.manager.enqueue(item());await until(()=>finish);f.manager.cancel();finish('file:///late.epub');await until(()=>f.jobs()[0]?.state==='error');
 assert.equal(f.commits.length,0);assert.deepEqual(f.cleans,['file:///late.epub']);f.manager.stop();
});
test('reopening an interrupted queue reconciles a saved book instead of importing it twice',async()=>{
 let downloaded=0; const saved=[{id:'gutenberg-1',item:item(),state:'preparing',progress:99,bookId:'already'}];
 const f=downloads({load:async()=>saved,hasBook:id=>id==='already',download:async()=>{downloaded++;return 'uri';}});await f.start();await until(()=>f.jobs()[0]?.state==='added');assert.equal(downloaded,0);assert.equal(f.commits.length,0);f.manager.stop();
});
test('a failed library commit remains retryable and never advertises an added book',async()=>{
 const f=downloads({commit:async()=>{throw Error('Disk full');}});await f.start();await f.manager.enqueue(item());await until(()=>f.jobs()[0]?.state==='error');assert.equal(f.jobs()[0].error,'Disk full');assert.equal(f.saved()[0].state,'error');f.manager.stop();
});
test('queue loading rejects corruption and removes personal keys from retained jobs',()=>{
 assert.throws(()=>readDownloadJobs({jobs:[]}));assert.throws(()=>readDownloadJobs([{id:'a',state:'queued',item:{}}]));
 const jobs=readDownloadJobs([{id:'a',state:'downloading',progress:44,item:{...item(),googleBooksKey:'secret',epubUrl:'https://example.com/book?key=secret'}}]);
 assert.equal(jobs[0].state,'queued');assert.equal(JSON.stringify(jobs).includes('secret'),false);
});
test('checked EPUB collection merges providers, expires individual checks and excludes Google access',async()=>{
 const store=storage(), work={...item('openlibrary-1'),catalogKind:'work'}, base=100000;
 await Promise.all(['gutenberg','standard'].map(source=>rememberCheckedEditions(store,work,{source,state:'available',editions:[{...item(source),source}]},base)));
 assert.equal((await checkedBooks(store,base+1))[0].epubEditions.length,2);
 await rememberCheckedEditions(store,work,{source:'google',state:'available',editions:[{...item('google'),source:'google',epubUrl:'https://x.test/?key=private'}]},base);
 assert.equal(JSON.stringify(await store.loadJSONStrict()).includes('private'),false);
 await rememberCheckedEditions(store,work,{source:'standard',state:'not-found',editions:[]},base+1);
 assert.equal((await checkedBooks(store,base+2))[0].epubEditions.length,1);
 assert.equal((await checkedBooks(store,base+86400001)).length,0);
});
test('reading-copy upgrade transfers unique passages and keeps ambiguous work only in the original',()=>{
 const original=book({id:'old',documentFingerprint:'a'.repeat(64)}), next=book({id:'updated',documentFingerprint:'a'.repeat(64)});
 const highlights=[{id:'h1',bookId:'old',text:'Unique quote.',note:'Keep my reflection'},{id:'h2',bookId:'old',text:'Repeated.'}];
 const result=readingUpgrade(original,next,[page('Unique quote.',1),page('Repeated.',2),page('Repeated.',3)],highlights,[],[]);
 assert.equal(result.highlights.length,1);assert.equal(result.highlights[0].note,'Keep my reflection');assert.equal(result.highlights[0].anchor.path,'body/1');assert.equal(result.skipped,1);assert.equal(highlights[0].bookId,'old');
 assert.throws(()=>readingUpgrade(original,{...next,documentFingerprint:'b'.repeat(64)},[],[],[],[]),/differs/);
});

test('uncertain queue acknowledgement after a confirmed import is recoverable without another download',async()=>{
 let durable=[], owned=new Set(), failOnce=true, transfers=0;
 const deps={load:async()=>durable,save:async jobs=>{if(jobs[0]?.state==='added'&&failOnce){failOnce=false;throw Error('Queue write uncertain');}durable=structuredClone(jobs);},download:async()=>{transfers++;return 'file:///book.epub';},parse:async()=>({book:book({id:'saved'}),pages:[page()]}),commit:async b=>{owned.add(b.id);},remember:async()=>{},hasBook:id=>owned.has(id),clean:()=>{},discard:()=>{}};
 let jobs;const first=createBookDownloads(deps);await first.start(value=>{jobs=value;});await first.enqueue(item());await until(()=>jobs[0]?.state==='error');first.stop();
 const reopened=createBookDownloads(deps);await reopened.start(value=>{jobs=value;});await until(()=>jobs[0]?.state==='added');assert.equal(transfers,1);reopened.stop();
});
test('a pending import recovery blocks a retry before network or replacement files are created',async()=>{
 let calls=0;const f=downloads({assertReady:async()=>{throw Error('Reopen to recover the earlier import');},download:async()=>{calls++;return 'uri';}});await f.start();await f.manager.enqueue(item());await until(()=>f.jobs()[0]?.state==='error');assert.equal(calls,0);assert.match(f.jobs()[0].error,/recover/);f.manager.stop();
});
test('cancellation during the durable preparation transition never commits a late file',async()=>{
 let release, jobs, commits=0;
 const manager=createBookDownloads({load:async()=>null,save:async value=>{if(value[0]?.state==='preparing'&&!release) await new Promise(done=>{release=done;});},download:async()=> 'file:///late.epub',parse:async()=>({book:book({id:'new'}),pages:[page()]}),commit:async()=>{commits++;},remember:async()=>{},hasBook:()=>false,clean:()=>{},discard:()=>{}});
 await manager.start(value=>{jobs=value;});await manager.enqueue(item());await until(()=>release);manager.cancel();release();await until(()=>jobs[0]?.state==='error');assert.equal(commits,0);manager.stop();
});

test('language preferences treat ISO aliases and regional tags as the same reading language',()=>{
 const {epubLanguage,preferredEditions}=load('./src/lib/epubLanguage.ts');assert.equal(epubLanguage('eng'),'en');assert.equal(epubLanguage('en-US'),'en');
 const editions=[{...item('fr'),languages:['fra']},{...item('en'),languages:['eng']}];assert.equal(preferredEditions(editions,'en')[0].id,'en');assert.equal(editions[0].id,'fr');
});
test('completion dates, import dates and review schedules survive sync and portable serialization',()=>{
 const {syncPayload}=load('./src/lib/syncModel.ts'),{portableBook}=load('./src/lib/portableBackup.ts'),{libraryBackupEntry}=load('./src/lib/libraryBackup.ts');
 const b=book({contentVersion:2,addedAt:'2026-11-01T00:00:00Z',completedAt:'2026-11-28T00:00:00Z',isFinished:true});
 for(const saved of [syncPayload('book',b),portableBook(b),libraryBackupEntry(b)]) {assert.equal(saved.addedAt,b.addedAt);assert.equal(saved.completedAt,b.completedAt);}
 const card=reviewCard({id:'v',bookId:'book',word:'word',definition:'meaning',masteryLevel:1},3,Date.parse('2026-11-28'));assert.equal(syncPayload('lexicon',card).nextReviewAt,card.nextReviewAt);
});
test('bookmark upgrade retries use an atomic ensure and cannot toggle saved work off',async()=>{
 const {createBookmarkStore,createBookmark}=load('./src/lib/bookmarks.ts');let bytes=null;const store=createBookmarkStore({getItem:async()=>bytes,setItem:async(_key,next)=>{bytes=next;}},'upgrade-ensure');
 const saved=createBookmark('new',page());await Promise.all([store.ensure(saved),store.ensure(saved)]);assert.equal((await store.load()).length,1);
});

test('legacy cloud false flags at 100% normalize to Finished and use their saved reading date',async()=>{
 const old=book({isFinished:false,lastOpened:'2026-11-01T00:00:00Z'});assert.equal(status.isBookFinished(old),true);assert.equal(status.finishedThisYear([old],new Date('2026-11-28')),1);
 let value={version:1,books:[old],removedBookIds:[],pendingFileRemovals:[]};
 const store=createLibraryStore({storageKey:key=>`legacy-finished:${key}`,loadJSONEntryStrict:async()=>({present:true,value}),saveJSONStrict:async(_key,next)=>{value=next;}});
 const saved=await store.patch('book',{lastOpened:'2027-01-01T00:00:00Z'});assert.equal(saved.books[0].isFinished,true);assert.equal(saved.books[0].completedAt,'2026-11-01T00:00:00Z');
 assert.equal(status.finishedThisYear(saved.books,new Date('2027-01-01')),0);
});

test('an updated reading copy does not count the same finished book twice this year',()=>{
 const old=book({id:'original',completedAt:'2026-11-01T00:00:00Z'}),copy=book({id:'copy',readingCopyOf:'original',completedAt:'2026-11-01T00:00:00Z'});
 assert.equal(status.finishedThisYear([old,copy],new Date('2026-11-28')),1);
});

test('stopping and restarting a controller waits for the aborted worker before recovering its queued job',async()=>{
 let count=0, finish;const f=downloads({download:async()=>{count++;if(count===1)return new Promise(done=>{finish=done;});return 'file:///second.epub';}});
 await f.start();await f.manager.enqueue(item());await until(()=>finish);f.manager.stop();const restarting=f.start();finish('file:///aborted.epub');await restarting;await until(()=>f.jobs()[0]?.state==='added');assert.equal(f.commits.length,1);assert.equal(count,2);f.manager.stop();
});

test('reading-copy bookmarks retain the canonical storage contract and colliding source passages stay in the original',()=>{
 const {createBookmark,readBookmarks}=load('./src/lib/bookmarks.ts');
 const first=page('First unique excerpt.',1),second=page('Second unique excerpt.',2),old=book({id:'old'}),next=book({id:'copy',documentFingerprint:'a'.repeat(64)});
 const a=createBookmark('old',first),b=createBookmark('old',second);
 const joined={...page('First unique excerpt.',1),paragraph2Rest:'Second unique excerpt.',source:{...first.source,paths:['body/1','body/2']}};
 const draft=readingUpgrade(old,next,[joined],[],[],[a,b]);assert.equal(draft.bookmarks.length,1);assert.equal(draft.skipped,1);
 assert.equal(readBookmarks(JSON.stringify(draft.bookmarks)).length,1);assert.equal(a.bookId,'old');assert.equal(b.bookId,'old');
});

test('cached checked EPUBs respect disabled providers without deleting their saved availability',async()=>{
 const store=storage(),work={...item('openlibrary-1'),catalogKind:'work'},now=100000;
 for(const source of ['gutenberg','standard']) await rememberCheckedEditions(store,work,{source,state:'available',editions:[{...item(source),source}]},now);
 assert.deepEqual((await checkedBooks(store,now+1,['standard']))[0].epubEditions.map(edition=>edition.source),['standard']);
 assert.deepEqual(await checkedBooks(store,now+1,[]),[]);
 assert.equal((await checkedBooks(store,now+1))[0].epubEditions.length,2);
});

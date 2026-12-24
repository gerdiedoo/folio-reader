const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const ts = require('typescript');
const JSZip = require('jszip');

// Exercise the real parser with real ZIP/XML/HTML dependencies. Only native
// filesystem access is replaced; these tests do not verify device storage.
const source = fs.readFileSync(path.join(__dirname, '../src/lib/epubParser.ts'), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true },
}).outputText;

const importHelpers = {};
vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src/lib/bookImport.ts'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText, { exports: importHelpers, Error });

async function fixture(body, { missingFile = false, missingReference = false, emptySpine = false } = {}) {
  const zip = new JSZip();
  zip.file('META-INF/container.xml', '<container><rootfiles><rootfile full-path="EPUB/content.opf"/></rootfiles></container>');
  zip.file('EPUB/content.opf', `<package><metadata><title>Test book</title><creator>Test author</creator></metadata><manifest><item id="chapter" href="text/chapter.xhtml" media-type="application/xhtml+xml"/></manifest><spine>${emptySpine ? '' : `<itemref idref="${missingReference ? 'absent' : 'chapter'}"/>`}</spine></package>`);
  if (!missingFile) zip.file('EPUB/text/chapter.xhtml', `<html><head><title>Chapter</title></head><body>${body}</body></html>`);
  return zip.generateAsync({ type: 'uint8array' });
}

function parser(bytes, { copyFails = false, cleanupFails = false, coverWrites = null, copyWait = null, onCopyStarted = () => {} } = {}) {
  const writes = [];
  class File {
    constructor(...parts) { this.size = bytes.length; this.uri = parts.join('/'); this.exists = false; }
    create() { this.exists = true; }
    write(value) { coverWrites.push({ uri: this.uri, bytes: Array.from(value) }); }
    delete() { this.exists = false; }
    async bytes() { return bytes; }
  }
  const exports = {};
  vm.runInNewContext(compiled, {
    exports,
    Error,
    console,
    require(name) {
      if (name === 'expo-crypto') return { randomUUID: () => require('node:crypto').randomUUID(), CryptoDigestAlgorithm: { SHA256: 'sha256' }, digest: async (_, value) => Uint8Array.from(require('node:crypto').createHash('sha256').update(value).digest()).buffer };
      if (['./epubStructure', './epubAssets', './bookPages', './bookChapters', './epubNavigation'].includes(name)) return require('./loadTypeScript.cjs').loadTypeScript(path.resolve(__dirname, '../src/lib', name + '.ts'));
      if (name === './bookImport') return importHelpers;
      if (name === 'expo-file-system') return { File };
      if (name === './localStore') return {
        coversDir() { writes.push('cover'); if (coverWrites) return 'file:///covers'; throw new Error('Unexpected cover access'); },
        persistBookFile() {
          writes.push('epub'); onCopyStarted();
          if (copyFails) throw new importHelpers.ImportStorageError('Could not save the EPUB file. Check available storage.');
          return copyWait ? copyWait.then(() => 'file:///saved.epub') : 'file:///saved.epub';
        },
        removeBookFiles() {
          writes.push('cleanup');
          if (cleanupFails === 'throw') throw new Error('Cleanup unavailable');
          return !cleanupFails;
        },
      };
      return require(name);
    },
  }, { filename: 'epubParser.js' });
  return { preview: () => exports.previewEpubCover('file:///input.epub'), parse: () => exports.parseEpubFile('file:///input.epub', 'input.epub'), refresh: pages => exports.refreshEpubChapters('file:///input.epub', pages), writes };
}

function paragraphs(result) {
  return Array.from(result.pages).flatMap(p => [
    p.dropCap + p.paragraph1,
    p.paragraph2Lead + p.highlightedText + p.paragraph2Rest,
  ]).filter(Boolean);
}

test('retains short dialogue, closing lines, and an unpaired final paragraph', async () => {
  const input = parser(await fixture('<p>Yes.</p><p>A longer sentence survives alongside the short dialogue.</p><p>THE END.</p>'));
  const result = await input.parse();
  assert.deepEqual(paragraphs(result), ['Yes.', 'A longer sentence survives alongside the short dialogue.', 'THE END.']);
  assert.equal(result.book.totalPages, 2);
  assert.equal(result.book.progressPercent, 0);
  assert.equal(result.book.coverStyle, 'image');
  assert.equal(result.book.lastOpened, 'Not yet read');
  assert.deepEqual(input.writes, ['epub']);
});

test('imports a short poem instead of inventing fallback content', async () => {
  const result = await parser(await fixture('<p>I wait.</p><p>You go.</p>')).parse();
  assert.deepEqual(paragraphs(result), ['I wait.', 'You go.']);
});

for (const text of ['a', 'é', '📖', 'lowercase opening']) {
  test(`preserves the first character without duplication or case changes: ${text}`, async () => {
    assert.deepEqual(paragraphs(await parser(await fixture(`<p>${text}</p>`)).parse()), [text]);
  });
}

test('ignores empty paragraphs without duplicating nested blockquotes', async () => {
  const result = await parser(await fixture('<p>  </p><blockquote><p>Stay.</p><p>Go.</p></blockquote>')).parse();
  assert.deepEqual(paragraphs(result), ['Stay.', 'Go.']);
});

for (const [name, body, options, message] of [
  ['empty content', '<p> </p>', {}, /No readable text/],
  ['image-only content', '<img src="page.png"/>', {}, /No readable text/],
  ['empty spine', '<p>Text.</p>', { emptySpine: true }, /No readable text/],
  ['missing chapter reference', '<p>Text.</p>', { missingReference: true }, /missing chapter/],
  ['missing chapter file', '<p>Text.</p>', { missingFile: true }, /missing a chapter file/],
]) {
  test(`rejects ${name} without saving an imported book`, async () => {
    const input = parser(await fixture(body, options));
    await assert.rejects(input.parse, message);
    assert.deepEqual(input.writes, []);
  });
}

test('rejects a ZIP without EPUB container metadata', async () => {
  const input = parser(await new JSZip().generateAsync({ type: 'uint8array' }));
  await assert.rejects(input.parse, /container.xml not found/);
  assert.deepEqual(input.writes, []);
});

// Plain-text fidelity: each source block should appear once, in document order.
for (const [name, body, expected] of [
  ['lists with nested paragraphs', '<ul><li>First item</li><li><p>Second item</p><ul><li>Nested item</li></ul></li></ul>', ['First item', 'Second item', 'Nested item']],
  ['mixed blockquote content', '<blockquote>Before.<p>Inside.</p>After.</blockquote>', ['Before.', 'Inside.', 'After.']],
  ['nested paragraph wrappers', '<div class="paragraph">Before.<p>Inside.</p>After.</div>', ['Before.', 'Inside.', 'After.']],
  ['direct body and section text', 'Opening.<section>Start.<div>Middle.</div>End.</section>Closing.', ['Opening.', 'Start.', 'Middle.', 'End.', 'Closing.']],
  ['table text', '<table><caption>Distances</caption><tr><th>Place</th><th>Miles</th></tr><tr><td>Home</td><td>12</td></tr></table>', ['Distances\nPlace | Miles\nHome | 12']],
  ['headings and captions', '<h1>Opening</h1><p>Text.</p><h2>Second part</h2><figure><figcaption>The river</figcaption></figure>', ['Opening', 'Text.', 'Second part', 'The river']],
  ['line breaks', '<p>First line<br/>Second line<br/>Last line</p>', ['First line', 'Second line', 'Last line']],
  ['entities and inline words', '<p>Fish &amp; chips with <em>salt</em> and <strong>pepper</strong>.</p>', ['Fish & chips with salt and pepper.']],
  ['non-reading markup', '<script>Secret script</script><style>.red {color:red}</style><!-- ignore --><p>Visible.</p>', ['Visible.']],
  ['definition lists', '<dl><dt>Folio</dt><dd>A leaf of a book.</dd></dl>', ['Folio', 'A leaf of a book.']],
]) {
  test(`preserves ${name} in order without duplicate blocks`, async () => {
    assert.deepEqual(paragraphs(await parser(await fixture(body)).parse()), expected);
  });
}

test('uses the visible chapter heading instead of the XHTML window title', async () => {
  const result = await parser(await fixture('<h1>Visible chapter</h1><p>Text.</p>')).parse();
  assert.equal(result.pages[0].chapterTitle, 'Visible chapter');
});

test('the phone-test EPUB retains its entire expected text sequence', async () => {
  const bytes = fs.readFileSync(path.join(__dirname, '../docs/fixtures/folio-content-check.epub'));
  const result = await parser(bytes).parse();
  assert.equal(result.book.title, 'Folio Content Check');
  assert.equal(result.pages[0].chapterTitle, 'Content Check');
  assert.deepEqual(paragraphs(result), [
    'Content Check', 'Yes.', 'Before the wrapper.', 'Before the nested paragraph.',
    'Inside the nested paragraph.', 'After the nested paragraph.', 'After the wrapper.',
    'List Check', 'First list item.', 'Second list item.', 'Nested list item.',
    'Before the quotation.', 'Inside the quotation.', 'After the quotation.',
    'Table Check', 'Journey distances\nPlace | Miles\nHome | 12',
    'First short line.', 'Second short line.', 'Fish & chips with salt and pepper.', 'THE END.',
  ]);
});


test('numbered resume-check EPUB retains all eight long paragraphs and both chapters', async () => {
  const bytes = fs.readFileSync(path.join(__dirname, '../docs/fixtures/folio-resume-check.epub'));
  const result = await parser(bytes).parse();
  const text = paragraphs(result);
  assert.equal(result.book.title, 'Folio Resume Check');
  assert.equal(text.length, 10);
  const numbered = text.filter(paragraph => paragraph.includes('This numbered sentence'));
  assert.equal(numbered.length, 8);
  for (const [index, name] of ['Amber', 'Brook', 'Cedar', 'Dawn', 'Ember', 'Fern', 'Grove', 'Harbor'].entries()) {
    assert.ok(numbered[index].startsWith(`${name}-001.`));
    assert.ok(numbered[index].includes(`${name}-080.`));
    assert.equal((numbered[index].match(/numbered sentence/g) || []).length, 80);
  }
  assert.equal(new Set(result.pages.map(p => p.chapterNumber)).size, 2);
});

test('EPUB copy failure rejects parsing and attempts rollback', async () => {
  const input = parser(await fixture('<p>Readable text.</p>'), { copyFails: true });
  await assert.rejects(input.parse, /Could not save the EPUB file/);
  assert.deepEqual(input.writes, ['epub', 'cleanup']);
});

test('EPUB copy failure reports incomplete cleanup instead of claiming success', async () => {
  const input = parser(await fixture('<p>Readable text.</p>'), { copyFails: true, cleanupFails: true });
  await assert.rejects(input.parse, /Some incomplete import files could not be removed/);
  assert.deepEqual(input.writes, ['epub', 'cleanup']);
});


test('unexpected cleanup errors do not mask the original EPUB copy failure', async () => {
  const input = parser(await fixture('<p>Readable text.</p>'), { copyFails: true, cleanupFails: 'throw' });
  await assert.rejects(input.parse, /Could not save the EPUB file.*Some incomplete import files could not be removed/);
});


test('EPUB 3 SVG cover wrappers save embedded raster artwork instead of an unsupported SVG thumbnail', async () => {
  const zip = await JSZip.loadAsync(await fixture('<p>A story.</p>'));
  zip.file('EPUB/content.opf', '<package><metadata><title>Illustrated book</title></metadata><manifest><item id="chapter" href="text/chapter.xhtml" media-type="application/xhtml+xml"/><item id="cover" href="images/cover.svg" media-type="image/svg+xml" properties="cover-image"/></manifest><spine><itemref idref="chapter"/></spine></package>');
  zip.file('EPUB/images/cover.svg', '<svg xmlns:xlink="http://www.w3.org/1999/xlink"><image xlink:href="art.jpg"/></svg>');
  zip.file('EPUB/images/art.jpg', Uint8Array.from([255, 216, 255, 224, 10, 20, 30, 40]));
  const coverWrites = [], input = parser(await zip.generateAsync({ type: 'uint8array' }), { coverWrites });
  const result = await input.parse();
  assert.equal(coverWrites.length, 1); assert.match(coverWrites[0].uri, /\.jpg$/);
  assert.deepEqual(coverWrites[0].bytes, [255, 216, 255, 224, 10, 20, 30, 40]);
  assert.equal(result.book.coverUrl, coverWrites[0].uri); assert.equal(result.book.coverStyle, 'image');
});

test('new imports fingerprint the actual EPUB bytes and preserve unique source text-node paths', async () => {
  const bytes = await fixture('<h1>First</h1><p><em>One</em> two three.</p><p>Four<br/>Five.</p>');
  const first = await parser(bytes).parse(), again = await parser(bytes).parse();
  const expected = require('node:crypto').createHash('sha256').update(bytes).digest('hex');
  assert.equal(first.book.documentFingerprint, expected); assert.equal(again.book.documentFingerprint, expected);
  const paths = first.pages.flatMap(page => Array.from(page.source.paths));
  assert.equal(new Set(paths).size, paths.length); assert.equal(paths.length, 4);
  for (const page of first.pages) { assert.equal(page.source.edition, expected); assert.equal(page.source.href, 'EPUB/text/chapter.xhtml'); assert.equal(page.source.version, 1); }
  assert.deepEqual(Array.from(again.pages, page => Array.from(page.source.paths)), Array.from(first.pages, page => Array.from(page.source.paths)));
  const changed = await parser(await fixture('<h1>First</h1><p>Different text.</p>')).parse();
  assert.notEqual(changed.book.documentFingerprint, expected);
});

test('native journey fixture imports all illustrated passages and its working fragment target without fabricated text',async()=>{
  const input=parser(new Uint8Array(fs.readFileSync(path.resolve(__dirname,'../docs/fixtures/folio-device-journey.epub'))));
  const result=await input.parse(), blocks=Array.from(result.pages).flatMap(page=>Array.from(page.rich??[]));
  assert.equal(blocks.filter(block=>/^Passage \d+\./.test(block.text)).length,40);
  assert.ok(blocks.some(block=>block.kind==='image'&&block.image.svg.includes('circle')));
  assert.ok(blocks.some(block=>block.targets.includes('note')));
  assert.ok(blocks.flatMap(block=>block.runs).some(run=>run.href==='EPUB/body.xhtml#note'));
  assert.ok(blocks.some(block=>block.text==='Yes.'));assert.ok(blocks.some(block=>block.text==='THE END.'));
});

test('EPUB preparation does not return an unresolved original-file copy as a completed import',async()=>{
 let release,started;const copyWait=new Promise(done=>release=done),copyStarted=new Promise(done=>started=done),input=parser(await fixture('<p>Keep the original.</p>'),{copyWait,onCopyStarted:started});
 let completed=false;const preparing=input.parse().then(result=>{completed=true;return result;});
 await copyStarted;
 assert.ok(input.writes.includes('epub'));assert.equal(completed,false);release();assert.equal((await preparing).book.fileLocation,'file:///saved.epub');
});

test('EPUB ZIP import preserves inline-styled poetry and excludes hidden source material', async () => {
 const result = await parser(await fixture('<p style="white-space:pre-wrap">First line\nSecond line\n\nFinal stanza</p><p>Visible text.<span hidden>Hidden material.</span></p>')).parse();
 assert.deepEqual(paragraphs(result), ['First line\nSecond line\n\nFinal stanza', 'Visible text.']);
 assert.equal(result.pages[0].rich[0].text, 'First line\nSecond line\n\nFinal stanza');
 assert.equal(result.pages[0].rich[0].kind, 'paragraph');
});

test('compatibility corpus preserves multilingual dialogue, poetry, code and simple scholarly structure', async () => {
  for (const sample of [
    { body:'<p>“Yes.”</p><p>“No.”</p>', expected:['“Yes.”','“No.”'] },
    { body:'<h1>詩</h1><p>春眠不覺曉<br/>處處聞啼鳥</p>', expected:['詩','春眠不覺曉','處處聞啼鳥'] },
    { body:'<p lang="ar" dir="rtl">مرحبا بالعالم</p><p lang="hi">नमस्ते दुनिया</p>', expected:['مرحبا بالعالم','नमस्ते दुनिया'] },
    { body:'<blockquote><p>A quiet line.</p></blockquote><pre>  x = 1\n  y = 2</pre>', expected:['A quiet line.','x = 1','y = 2'] },
    { body:'<h2>Results</h2><table><tr><th>Year</th><th>Value</th></tr><tr><td>2026</td><td>42</td></tr></table>', expected:['Results','Year','2026','42'] },
  ]) {
    const result = await parser(await fixture(sample.body)).parse(); const text = paragraphs(result).join('\n');
    for (const expected of sample.expected) assert.ok(text.includes(expected), `Missing source text: ${expected}`);
    assert.equal(result.book.contentVersion,2);
  }
});
test('large synthetic reflowable corpus reports parser cost and preserves its final short line', async t => {
  const count = 2400, body = Array.from({length:count},(_,i)=>`<p>Passage ${i}: A measured reading fixture with preserved text.</p>`).join('')+'<p>End.</p>';
  const bytes = await fixture(body), before = process.memoryUsage().heapUsed, started = performance.now();
  const result = await parser(bytes).parse();
  assert.equal(paragraphs(result).length,count+1); assert.equal(paragraphs(result).at(-1),'End.');
  t.diagnostic(JSON.stringify({fixture:'synthetic-2400-paragraphs',milliseconds:Math.round(performance.now()-started),heapDeltaBytes:process.memoryUsage().heapUsed-before,epubBytes:bytes.length,scope:'Node parser with mocked native storage, not Android memory/energy'}));
});

test('public-domain Alice corpus prepares complete chapter text with the current content model', async t => {
  const corpus = path.join(__dirname,'fixtures/alice-epubjs.epub');
  const bytes = new Uint8Array(fs.readFileSync(corpus)); const started = performance.now();
  const result = await parser(bytes,{coverWrites:[]}).parse();
  const text = paragraphs(result).join('\n');
  assert.match(result.book.title,/Alice/i); assert.match(text,/rabbit-hole/i); assert.match(text,/sister/i); assert.match(text,/what a wonderful dream it had been/i);
  const sources = new Set(result.pages.map(page => page.source.href));
  for (let chapter = 1; chapter <= 10; chapter++) assert.ok(sources.has(`OPS/chapter_${String(chapter).padStart(3,'0')}.xhtml`));
  assert.ok(result.pages.length>100); assert.equal(result.book.contentVersion,2);
  t.diagnostic(JSON.stringify({fixture:'public-domain-Alice',pages:result.pages.length,epubBytes:bytes.length,milliseconds:Math.round(performance.now()-started),scope:'Real EPUB parser; native filesystem mocked'}));
});

async function navigationFixture(kind = 'epub3', emptyAnchors = false) {
  const zip = new JSZip();
  zip.file('META-INF/container.xml', '<container><rootfiles><rootfile full-path="EPUB/book.opf"/></rootfiles></container>');
  const navItem = kind === 'epub3' ? '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>' : '<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>';
  zip.file('EPUB/book.opf', `<package><metadata><title>Navigation fixture</title><creator>Fixture author</creator></metadata><manifest>${navItem}<item id="front" href="text/front.xhtml" media-type="application/xhtml+xml"/><item id="thanks" href="text/thanks.xhtml" media-type="application/xhtml+xml"/><item id="story" href="text/story.xhtml" media-type="application/xhtml+xml"/></manifest><spine toc="ncx"><itemref idref="front"/><itemref idref="thanks"/><itemref idref="story"/></spine></package>`);
  zip.file('EPUB/text/front.xhtml', '<html><head><title>A wrong window title</title></head><body><h1 id="toc">Contents</h1><p><a href="story.xhtml#one">First light</a></p></body></html>');
  zip.file('EPUB/text/thanks.xhtml', '<html><head><title>A wrong window title</title></head><body><h1 id="thanks">Acknowledgments</h1><p>For the readers.</p></body></html>');
  zip.file('EPUB/text/story.xhtml', '<html><head><title>Acknowledgments</title></head><body><p>An opening line.</p><section id="part"><h1>Part I</h1><h2>Dawn</h2><p>A part introduction.</p><p>One more introductory line.</p></section><section id="one"><h1>1</h1><h2>First light</h2><p>The first story paragraph.</p></section><section id="six"><h1>6</h1><h2>Far shore</h2><p>The final story paragraph.</p></section></body></html>');
  if (kind === 'epub3') zip.file('EPUB/nav.xhtml', '<html><body><nav epub:type="landmarks"><a href="text/story.xhtml">Wrong landmark</a></nav><nav epub:type="page-list"><a href="text/story.xhtml">Wrong page</a></nav><nav epub:type="toc"><ol><li><a href="text/front.xhtml#toc">Contents</a></li><li><a href="text/thanks.xhtml#thanks">Acknowledgments</a></li><li><a href="text/story.xhtml#part">Part I: Dawn</a><ol><li><a href="text/story.xhtml#one">Chapter 1: First light</a></li><li><a href="text/story.xhtml#six">Chapter 6: Far shore</a></li></ol></li><li><a href="https://example.org/other">External</a></li></ol></nav></body></html>');
  else zip.file('EPUB/toc.ncx', '<ncx><navMap><navPoint><navLabel><text>Contents</text></navLabel><content src="text/front.xhtml#toc"/></navPoint><navPoint><navLabel><text>Acknowledgments</text></navLabel><content src="text/thanks.xhtml#thanks"/></navPoint><navPoint><navLabel><text>Part I: Dawn</text></navLabel><content src="text/story.xhtml#part"/><navPoint><navLabel><text>Chapter 1: First light</text></navLabel><content src="text/story.xhtml#one"/></navPoint><navPoint><navLabel><text>Chapter 6: Far shore</text></navLabel><content src="text/story.xhtml#six"/></navPoint></navPoint></navMap></ncx>');
  if (emptyAnchors) {
    let story=await zip.file('EPUB/text/story.xhtml').async('string');
    for (const id of ['part','one','six']) story=story.replace(`<section id="${id}">`,`<a ${id==='six'?'name':'id'}="${id}"></a><section>`);
    zip.file('EPUB/text/story.xhtml',story);
  }
  return zip.generateAsync({ type: 'uint8array' });
}
for (const kind of ['epub3', 'epub2']) test(`${kind} uses original TOC labels and fragment boundaries, without counting front matter as chapters`, async () => {
 const result = await parser(await navigationFixture(kind)).parse();
 const { readingChapters, readingChapterIndex } = require('./loadTypeScript.cjs').loadTypeScript(path.resolve(__dirname,'../src/lib/bookChapters.ts'));
 const chapters = readingChapters(result.pages), original = chapters.filter(chapter => chapter.id.startsWith('nav:'));
 assert.deepEqual(original.map(chapter => chapter.title), ['Contents','Acknowledgments','Part I: Dawn','Chapter 1: First light','Chapter 6: Far shore']);
 assert.deepEqual(original.map(chapter => chapter.depth), [0,0,0,1,1]);
 assert.equal(result.book.currentChapter,'Contents');
 const first = original.find(chapter => chapter.title.startsWith('Chapter 1'));
 assert.ok(first.wordOffset>0, 'A fragment in the second block needs a precise source-word destination');
 assert.equal(chapters[readingChapterIndex(chapters,first.startIndex,first.wordOffset)].title,first.title);
 assert.notEqual(chapters[readingChapterIndex(chapters,first.startIndex,0)].title,first.title);
 const text = paragraphs(result);
 for (const heading of ['Contents','Acknowledgments','Part I','Dawn','1','First light','6','Far shore']) assert.ok(text.includes(heading));
 assert.equal(text.filter(text=>text==='The first story paragraph.').length,1);
 assert.ok(!result.pages.some(page=>/^CHAPTER \d+$/.test(page.chapterNumber)));
});
test('opening an old cached EPUB refreshes only navigation and preserves every source anchor and page', async () => {
 const f=parser(await navigationFixture()); const result=await f.parse();
 const old=Array.from(result.pages,page=>{const copy={...page,chapterTitle:'ACKNOWLEDGMENTS',chapterNumber:'CHAPTER 9'};delete copy.section;delete copy.sectionStarts;return copy;});
 const before=old.map(page=>({source:JSON.stringify(page.source),text:page.dropCap+page.paragraph1+page.highlightedText,page:page.pageNumber,loc:page.locNumber}));
 const writes=f.writes.length;const refreshed=await f.refresh(old);
 assert.deepEqual(Array.from(refreshed,page=>({source:JSON.stringify(page.source),text:page.dropCap+page.paragraph1+page.highlightedText,page:page.pageNumber,loc:page.locNumber})),before);
 assert.equal(f.writes.length,writes);assert.equal(old[0].chapterNumber,'CHAPTER 9');
 assert.equal(refreshed[0].chapterTitle,'Contents');
 const {sourceAnchorForPosition,resolveSourceAnchor}=require('./loadTypeScript.cjs').loadTypeScript(path.resolve(__dirname,'../src/lib/sourceAnchors.ts'));
 const page=old[4],anchor=sourceAnchorForPosition(page,{wordOffset:2});
 assert.deepEqual(resolveSourceAnchor(anchor,refreshed),resolveSourceAnchor(anchor,old));
});
test('damaged optional navigation falls back to original headings without invented chapter ordinals', async () => {
 const result=await parser(await fixture('<h1>Part I</h1><h2>Dawn</h2><p>A short introduction.</p><h1>1</h1><h2>First light</h2><p>Story.</p>')).parse();
 const {readingChapters}=require('./loadTypeScript.cjs').loadTypeScript(path.resolve(__dirname,'../src/lib/bookChapters.ts'));
 assert.deepEqual(readingChapters(result.pages).map(chapter=>chapter.title),['Part I · Dawn','1 · First light']);
});

test('EPUB 2 empty id/name anchors resolve to the following heading and old caches recover their targets', async () => {
 const f=parser(await navigationFixture('epub2',true)),result=await f.parse();
 const {readingChapters}=require('./loadTypeScript.cjs').loadTypeScript(path.resolve(__dirname,'../src/lib/bookChapters.ts'));
 assert.ok(readingChapters(result.pages).some(chapter=>chapter.title==='Chapter 1: First light'));
 assert.ok(readingChapters(result.pages).some(chapter=>chapter.title==='Chapter 6: Far shore'));
 const old=Array.from(result.pages,page=>{const copy={...page,rich:Array.from(page.rich,block=>block?{...block,targets:Array.from(block.targets).filter(id=>!['part','one','six'].includes(id))}:null)};delete copy.section;delete copy.sectionStarts;return copy;});
 const before=old.map(page=>JSON.stringify({source:page.source,text:page.dropCap+page.paragraph1+page.highlightedText,page:page.pageNumber}));
 const writes=f.writes.length,refreshed=await f.refresh(old);
 assert.deepEqual(Array.from(refreshed,page=>JSON.stringify({source:page.source,text:page.dropCap+page.paragraph1+page.highlightedText,page:page.pageNumber})),before);
 assert.ok(readingChapters(refreshed).some(chapter=>chapter.title==='Chapter 1: First light'));
 assert.ok(readingChapters(refreshed).some(chapter=>chapter.title==='Chapter 6: Far shore'));
 assert.equal(f.writes.length,writes);
});

test('preview recovers the declared cover from the stored EPUB without saving any files', async () => {
  const zip = await JSZip.loadAsync(await fixture('<p>Hello</p>'));
  zip.file('EPUB/content.opf', '<package><metadata><meta name="cover" content="front"/></metadata><manifest><item id="front" href="front.xhtml" media-type="application/xhtml+xml"/></manifest></package>');
  zip.file('EPUB/front.xhtml', '<html><body><img src="art.jpg"/></body></html>');
  zip.file('EPUB/art.jpg', Uint8Array.of(255,216,255));
  const input = parser(await zip.generateAsync({ type: 'uint8array' }));
  assert.equal((await input.preview()).uri, 'data:image/jpeg;base64,/9j/');
  assert.deepEqual(input.writes, []);
  assert.equal(await parser(await fixture('<p>Text only</p>')).preview(), null);
});

test('offline document conversions survive the real EPUB parser with stable editions', async () => {
  const { readingCopy } = require('./loadTypeScript.cjs').loadTypeScript('./src/lib/documentImport.ts');
  const docx = new JSZip().file('word/document.xml','<w:document><w:body><w:p><w:r><w:t>Hel</w:t></w:r><w:r><w:t>lo</w:t></w:r></w:p></w:body></w:document>');
  for (const [name, data, expected] of [
    ['Sample.TXT', 'Two < three & four\r\n你好', ['Two < three & four','你好']],
    ['Sample.md', '# Chapter 1\n\nOne line.', ['Chapter 1','One line.']],
    ['Sample.xhtml', '<html><head><title>Test</title></head><body><script>ignore</script><h1>Chapter</h1><p>One <em>line</em>.</p><img src="https://example.org/remote"/></body></html>', ['Chapter','One line.']],
    ['Sample.fb2', '<FictionBook><body><section><title><p>Title</p></title><p>Привет</p></section></body></FictionBook>', ['Title','Привет']],
    ['Sample.docx', await docx.generateAsync({ type: 'uint8array' }), ['Hello']],
  ]) {
    const bytes = Buffer.from(data);
    const copy = await readingCopy(name, bytes);
    assert.deepEqual(copy, await readingCopy(name, bytes));
    const result = await parser(copy).parse();
    assert.deepEqual(paragraphs(result), expected, name);
    assert.ok(result.book.documentFingerprint);
  }
  await assert.rejects(readingCopy('x.pdf', Buffer.from('PDF')), /supported/);
  await assert.rejects(readingCopy('x.txt', Buffer.from([0,1,2])), /UTF-8/);
  await assert.rejects(readingCopy('x.html', Buffer.from('<script>foo</script>')), /No readable/);
  await assert.rejects(readingCopy('x.txt', Buffer.alloc(4194305)), /limit/);
});

test('EPUB 2 guide artwork takes precedence over unrelated illustrations', async () => {
  const zip = await JSZip.loadAsync(await fixture('<p>Hello</p>'));
  zip.file('EPUB/content.opf', '<package><manifest><item id="first" href="map.png" media-type="image/png"/></manifest><guide><reference type="cover" href="pages/title.html#front"/></guide></package>');
  zip.file('EPUB/pages/title.html', '<html><body><img src="../art.jpg"/></body></html>');
  zip.file('EPUB/art.jpg', Uint8Array.of(255,216,255));
  const input = parser(await zip.generateAsync({ type: 'uint8array' }));
  assert.equal((await input.preview()).ext, 'jpg');
});

test('picker passes EPUB through and clears converted cache files after success and failure', async () => {
  const files = new Map([['file:///my.txt', Buffer.from('First line')], ['file:///my.epub', await fixture('<p>Original</p>')]]);
  const originalPaths = [...files.keys()];
  class File {
    constructor(...segments) { this.uri = segments.join('/'); }
    get size() { return files.get(this.uri).length; }
    get exists() { return files.has(this.uri); }
    async bytes() { return files.get(this.uri); }
    create() { assert.ok(!this.exists); files.set(this.uri, Buffer.alloc(0)); }
    write(bytes) { files.set(this.uri, bytes); }
    delete() { files.delete(this.uri); }
  }
  const exports = {};
  let failCopy = false;
  const modules = {
    'expo-file-system': { File, Paths: { cache: 'file:///cache' } },
    'expo-crypto': { randomUUID: () => 'test' },
    './documentImport': require('./loadTypeScript.cjs').loadTypeScript('./src/lib/documentImport.ts'),
    './epubParser': { parseEpubFile: async uri => parser(files.get(uri), { copyFails: failCopy }).parse() },
  };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src/lib/localBook.ts'), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText, { exports, require: name => modules[name], console });
  const parsed = await exports.parseLocalBook(originalPaths[0], 'my.txt', {});
  assert.equal(parsed.book.fileFormat, 'TXT (text copy)');
  assert.deepEqual(paragraphs(parsed), ['First line']);
  assert.deepEqual([...files.keys()], originalPaths);
  const epub = await exports.parseLocalBook(originalPaths[1], 'my.epub', {});
  assert.equal(epub.book.fileFormat, 'EPUB');
  failCopy = true;
  await assert.rejects(exports.parseLocalBook(originalPaths[0], 'my.txt', {}), /Could not save/);
  assert.deepEqual([...files.keys()], originalPaths);
});

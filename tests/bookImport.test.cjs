const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const ts = require('typescript');
function compiled(name) {
  return ts.transpileModule(fs.readFileSync(path.resolve(__dirname, '../src/lib', name + '.ts'), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true },
  }).outputText;
}
const helper = {};
vm.runInNewContext(compiled('bookImport'), { exports: helper, Error });
const { createImportCommitter, ImportStorageError } = helper;
const coverHelpers = {};
vm.runInNewContext(compiled('bookCover'), { exports: coverHelpers, Error, URL });
const book = id => ({ id, title: id, coverUrl: '', fileLocation: `file:///docs/folio/books/${id}.epub` });
const pages = [{ paragraph1: 'Saved text', dropCap: '', paragraph2Lead: '', highlightedText: '', paragraph2Rest: '', chapterTitle: 'One', chapterNumber: '1', folioNumber: '1', pageNumber: 1, totalBookPages: 1, locNumber: 100, totalLoc: 200, minutesLeftInChapter: 1 }];
function gate() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}
function device({ fixedClock = false } = {}) {
  const files = new Map(), directories = new Set(), deleted = [], failingDeletes = new Set();
  const control = { failAt: '', failingDeletes, files, deleted };
  const uri = parts => parts.map(p => typeof p === 'string' ? p : p.uri).join('/').replace(/\/$/, '');
  class Directory {
    constructor(...parts) { this.uri = uri(parts); }
    get exists() { return directories.has(this.uri); }
    create() { if (control.failAt === 'mkdir') throw Error('Directory unavailable'); directories.add(this.uri); }
  }
  class File {
    constructor(...parts) { this.uri = uri(parts); }
    get exists() { return files.has(this.uri); }
    get size() { return files.get(this.uri)?.length ?? 0; }
    create() { files.set(this.uri, ''); }
    write(data) {
      files.set(this.uri, control.failAt === 'write' ? 'partial' : data);
      if (control.failAt === 'write') throw Error('Disk full');
    }
    rename(name) {
      const next = this.uri.slice(0, this.uri.lastIndexOf('/') + 1) + name;
      if (!this.exists || files.has(next)) throw Error('Invalid move');
      files.set(next, files.get(this.uri)); files.delete(this.uri); this.uri = next;
    }
    copySync(destination) { files.set(destination.uri, files.get(this.uri)); }
    async copy(destination) {
      await control.copyGate?.promise;
      files.set(destination.uri, control.failAt === 'copy' ? 'partial' : files.get(this.uri));
      if (control.failAt === 'copy') throw Error('Copy failed');
    }
    delete() {
      deleted.push(this.uri);
      if (failingDeletes.has(this.uri)) throw Error('Delete failed');
      files.delete(this.uri);
    }
    async text() { return files.get(this.uri); }
  }
  const storage = new Map();
  const asyncStorage = {
    async getItem(key) { return storage.get(key) ?? null; },
    async setItem(key, value) { storage.set(key, value); },
  };
  const exports = {};
  vm.runInNewContext(compiled('localStore'), {
    exports, Error, Date: fixedClock ? { now: () => 123 } : Date, Math: fixedClock ? { random: () => 0.5 } : Math, console: { warn() {} },
    require(name) {
      if (name === '@react-native-async-storage/async-storage') return asyncStorage;
      if (name === 'expo-file-system') return { File, Directory, Paths: { document: 'file:///docs' } };
      if (name === 'expo-crypto') return { randomUUID: require('node:crypto').randomUUID };
      if (name === './jsonChunks') return require('./loadTypeScript.cjs').loadTypeScript(path.resolve(__dirname, '../src/lib/jsonChunks.ts'));
      if (name === './bookPages') return require('./loadTypeScript.cjs').loadTypeScript(path.resolve(__dirname, '../src/lib/bookPages.ts'));
      if (name === './bookImport') return helper;
      if (name === './bookCover') return coverHelpers;
      throw Error('Unexpected dependency ' + name);
    },
  });
  return { ...control, control, store: exports, asyncStorage, storage, setFailure(value) { control.failAt = value; } };
}

test('filesystem adapter page writes and original EPUB copies return only after storing the data', async () => {
  const d = device();
  d.files.set('file:///picked.epub', 'original EPUB');
  assert.equal(await d.store.persistBookFile('file:///picked.epub', 'new'), 'file:///docs/folio/books/new.epub');
  d.store.savePages('new', pages);
  assert.equal(d.files.get('file:///docs/folio/books/new.epub'), 'original EPUB');
  assert.deepEqual(JSON.parse(d.files.get('file:///docs/folio/pages/new.json')), pages);
});

test('strict JSON entries distinguish a missing key from a stored null without hiding parsing failures', async () => {
  const d = device(), scoped = d.store.createLocalStore('account-A');
  assert.equal((await scoped.loadJSONEntryStrict('highlightArchive')).present, false);
  d.storage.set(scoped.storageKey('highlightArchive'), 'null');
  const entry = await scoped.loadJSONEntryStrict('highlightArchive');
  assert.equal(entry.present, true);
  assert.equal(entry.value, null);
  d.storage.set(scoped.storageKey('highlightArchive'), '{');
  await assert.rejects(scoped.loadJSONEntryStrict('highlightArchive'));
});

for (const failure of ['mkdir', 'write']) {
  test(`page ${failure} failure is surfaced instead of swallowed`, async () => {
    const d = device(); d.setFailure(failure);
    assert.throws(() => d.store.savePages('new', pages), error => error instanceof ImportStorageError && /reading text/.test(error.message));
  });
}

test('original EPUB copy failure is surfaced instead of returning an absent file location', async () => {
  const d = device(); d.setFailure('copy');
  await assert.rejects(d.store.persistBookFile('file:///picked.epub', 'new'), /Could not save the EPUB file/);
});

test('rollback removes partial import data and owned cover, without deleting the chosen source or other books', () => {
  const d = device();
  const owned = ['file:///docs/folio/pages/new.json', 'file:///docs/folio/books/new.epub', 'file:///docs/folio/covers/new.png'];
  const protectedFiles = ['file:///picked.epub', 'file:///docs/folio/books/other.epub'];
  for (const uri of [...owned, ...protectedFiles]) d.files.set(uri, 'content');
  assert.equal(d.store.removeBookFiles('new', owned[2]), true);
  for (const uri of owned) assert.ok(!d.files.has(uri));
  for (const uri of protectedFiles) assert.ok(d.files.has(uri));
});

test('rollback tries remaining files after a delete failure and reports incomplete cleanup', () => {
  const d = device();
  for (const uri of ['file:///docs/folio/pages/new.json', 'file:///docs/folio/books/new.epub']) d.files.set(uri, 'partial');
  d.failingDeletes.add('file:///docs/folio/pages/new.json');
  assert.equal(d.store.removeBookFiles('new'), false);
  assert.ok(!d.files.has('file:///docs/folio/books/new.epub'));
});

test('rollback never removes an external cover URL or a different book cover', () => {
  const d = device();
  const external = 'file:///picked-cover.png', other = 'file:///docs/folio/covers/other.png';
  d.files.set(external, 'original'); d.files.set(other, 'other');
  d.store.removeBookFiles('new', external); d.store.removeBookFiles('new', other);
  assert.ok(d.files.has(external)); assert.ok(d.files.has(other));
});

test('strict metadata persistence rejects errors while the legacy best-effort helper stays compatible', async () => {
  const d = device();
  d.asyncStorage.setItem = async () => { throw Error('Storage unavailable'); };
  await assert.rejects(d.store.saveJSONStrict('books', [book('new')]), /Storage unavailable/);
  await d.store.saveJSON('settings', { theme: 'white' });
});

test('same-key writes execute in order and a failed write does not poison the queue', async () => {
  const d = device(), paused = gate(), calls = [];
  d.asyncStorage.setItem = async (key, value) => {
    calls.push(value);
    if (value === '"old"') { await paused.promise; throw Error('first write failed'); }
    d.storage.set(key, value);
  };
  const first = d.store.saveJSONStrict('books', 'old');
  const second = d.store.saveJSONStrict('books', 'new');
  const outcome = Promise.allSettled([first, second]);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls, ['"old"']);
  paused.resolve();
  const results = await outcome;
  assert.equal(results[0].status, 'rejected'); assert.equal(results[1].status, 'fulfilled');
  assert.equal(d.storage.get('folio.v1.books'), '"new"');
});

test('the import stays pending until both pages and library entry are durable', async () => {
  const paused = gate(), events = [];
  const commit = createImportCommitter({
    savePages() { events.push('pages'); },
    async saveLibraryEntry() { events.push('library'); await paused.promise; },
    removeFiles() { events.push('cleanup'); return true; },
  });
  let done = false;
  const importing = commit(book('new'), pages).then(() => { done = true; });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(events, ['pages', 'library']); assert.equal(done, false);
  paused.resolve(); await importing; assert.equal(done, true);
});

for (const failure of ['pages', 'metadata']) {
  test(`${failure} failure rejects the import and rolls back its files`, async () => {
    const events = [];
    const commit = createImportCommitter({
      savePages() { events.push('pages'); if (failure === 'pages') throw Error('full'); },
      async saveLibraryEntry() { events.push('metadata'); throw Error('full'); },
      removeFiles(id) { events.push('cleanup:' + id); return true; },
    });
    await assert.rejects(commit(book('new'), pages), /Check available storage/);
    assert.deepEqual(events, failure === 'pages' ? ['pages', 'cleanup:new'] : ['pages', 'metadata', 'cleanup:new']);
  });
}

test('missing original file and empty reading data are rejected before registration', async () => {
  let registered = false;
  const commit = createImportCommitter({ savePages() {}, async saveLibraryEntry() { registered = true; }, removeFiles() { return true; } });
  await assert.rejects(commit({ ...book('new'), fileLocation: undefined }, pages));
  await assert.rejects(commit(book('new'), []));
  assert.equal(registered, false);
});

test('rollback failure is included in the import error', async () => {
  const commit = createImportCommitter({ savePages() { throw Error('full'); }, async saveLibraryEntry() {}, removeFiles() { return false; } });
  await assert.rejects(commit(book('new'), pages), /Some incomplete import files could not be removed/);
});

test('consecutive imports commit separately and a failed import can be retried', async () => {
  const entries = [], removed = [];
  let fail = true;
  const commit = createImportCommitter({
    savePages(id) { if (id === 'first' && fail) throw Error('full'); },
    async saveLibraryEntry(item) { entries.push(item.id); },
    removeFiles(id) { removed.push(id); return true; },
  });
  const results = await Promise.allSettled([commit(book('first'), pages), commit(book('second'), pages)]);
  assert.equal(results[0].status, 'rejected'); assert.equal(results[1].status, 'fulfilled');
  fail = false; await commit(book('first'), pages);
  assert.deepEqual(entries, ['second', 'first']); assert.deepEqual(removed, ['first']);
});

test('strict library reads distinguish missing storage from unreadable or corrupt data', async () => {
  const d = device();
  assert.equal(await d.store.loadJSONStrict('books'), null);
  d.storage.set('folio.v1.books', '{');
  await assert.rejects(d.store.loadJSONStrict('books'));
  assert.equal(d.storage.get('folio.v1.books'), '{');
  d.asyncStorage.getItem = async () => { throw Error('Read unavailable'); };
  await assert.rejects(d.store.loadJSONStrict('books'), /Read unavailable/);
});

test('account A, B and Guest caches and reading files stay separate across switches', async () => {
  const d = device();
  const a = d.store.createLocalStore('project:A'), b = d.store.createLocalStore('project:B'), guest = d.store.createLocalStore('project:guest');
  const list = [{ id: 'same', title: 'A private book' }];
  await a.saveJSONStrict('books', list); a.savePages('same', [{ ...pages[0], paragraph1: 'A private passage' }]);
  assert.equal(await b.loadJSON('books'), null); assert.equal(await guest.loadJSON('books'), null);
  assert.equal(await b.loadPages('same'), null); assert.equal(await guest.loadPages('same'), null);
  await b.saveJSONStrict('books', [{ id: 'same', title: 'B book' }]); b.savePages('same', [{ ...pages[0], paragraph1: 'B passage' }]);
  assert.equal((await a.loadPages('same'))[0].paragraph1, 'A private passage');
  assert.equal((await b.loadPages('same'))[0].paragraph1, 'B passage');
  b.removeBookFiles('same');
  assert.equal((await a.loadPages('same'))[0].paragraph1, 'A private passage');
  const reopenedA = d.store.createLocalStore('project:A');
  assert.deepEqual(JSON.parse(JSON.stringify(await reopenedA.loadJSON('books'))), list);
});

test('late work on A retains A storage even after B is opened', async () => {
  const d = device(), a = d.store.createLocalStore('project:A');
  const pending = a.saveJSONStrict('highlights', [{ text: 'A only' }]);
  const b = d.store.createLocalStore('project:B');
  await pending;
  assert.equal(await b.loadJSON('highlights'), null);
  assert.equal((await a.loadJSON('highlights'))[0].text, 'A only');
});

test('unattributed legacy caches and files are preserved without being adopted by accounts or Guest', async () => {
  const d = device();
  d.storage.set('folio.v1.books', JSON.stringify([{ id: 'old', title: 'Unattributed' }]));
  d.files.set('file:///docs/folio/pages/old.json', JSON.stringify([{ paragraph1: 'Unattributed text' }]));
  for (const scope of ['project:A', 'project:B', 'project:guest']) {
    const store = d.store.createLocalStore(scope);
    assert.equal(await store.loadJSON('books'), null); assert.equal(await store.loadPages('old'), null);
    store.removeBookFiles('old');
  }
  assert.equal((await d.store.loadJSON('books'))[0].title, 'Unattributed');
  assert.ok(d.files.has('file:///docs/folio/pages/old.json'));
});

test('untrusted book IDs cannot traverse out of an account file namespace', async () => {
  const d = device(), b = d.store.createLocalStore('project:B');
  for (const id of ['../A/private', '/absolute', 'same/../../private', 'same%2Fprivate', '..', '']) {
    assert.equal(await b.loadPages(id), null);
    assert.throws(() => b.savePages(id, pages));
    assert.equal(b.removeBookFiles(id), false);
  }
  assert.equal(d.deleted.length, 0);
});

test('returning to A waits for its previous pending metadata write; B does not wait for A', async () => {
  const d = device(), paused = gate();
  const a = d.store.createLocalStore('project:A');
  const originalSet = d.asyncStorage.setItem;
  d.asyncStorage.setItem = async (key, value) => { if (key === a.storageKey('books')) await paused.promise; return originalSet(key, value); };
  const saving = a.saveJSONStrict('books', [{ id: 'same', title: 'Newest A' }]);
  let returned = false;
  const reading = d.store.createLocalStore('project:A').loadJSONStrict('books').then(value => { returned = true; return value; });
  assert.equal(await d.store.createLocalStore('project:B').loadJSONStrict('books'), null);
  assert.equal(returned, false);
  paused.resolve(); await saving;
  assert.equal((await reading)[0].title, 'Newest A');
});

test('picked cover photos are copied to unique scoped files and the source remains intact', async () => {
  const d = device(), scoped = d.store.createLocalStore('account-A');
  d.files.set('file:///picked/photo.jpeg', 'photo bytes');
  const first = await scoped.persistCoverImage('file:///picked/photo.jpeg', 'book');
  const second = await scoped.persistCoverImage('file:///picked/photo.jpeg', 'book');
  assert.notEqual(first, second); assert.ok(first.startsWith('file:///docs/folio/accounts/account-A/covers/custom-book-'));
  assert.equal(d.files.get(first), 'photo bytes'); assert.equal(d.files.get('file:///picked/photo.jpeg'), 'photo bytes');
  assert.equal(scoped.removeCustomCover('book', first), true); assert.ok(!d.files.has(first)); assert.ok(d.files.has(second));
});

for (const failure of ['mkdir', 'copy']) {
  test(`a cover ${failure} failure rejects instead of returning a cache URI and cleans any partial copy`, async () => {
    const d = device(); d.files.set('file:///picked/photo.jpg', 'original'); d.setFailure(failure);
    await assert.rejects(d.store.persistCoverImage('file:///picked/photo.jpg', 'book'), /Could not save the selected photo/);
    assert.equal(d.files.get('file:///picked/photo.jpg'), 'original');
    assert.ok(![...d.files.keys()].some(uri => uri.includes('/covers/custom-')));
  });
}

test('custom-cover cleanup never removes original, imported, other-book, other-account or traversal paths', () => {
  const d = device(), scoped = d.store.createLocalStore('account-A');
  const paths = ['file:///picked/photo.jpg', 'file:///docs/folio/accounts/account-A/covers/book.jpg',
    'file:///docs/folio/accounts/account-A/covers/custom-other-123.jpg',
    'file:///docs/folio/accounts/account-B/covers/custom-book-123.jpg',
    'file:///docs/folio/accounts/account-A/covers/custom-book-123/../../private.jpg',
    'file:///docs/folio/accounts/account-A/covers/custom-BOOK--123-abc.jpg',
    'file:///docs/folio/accounts/account-A/covers/custom-book-123-1763670000000.jpg',
    'file:///docs/folio/accounts/account-A/covers/custom-book--123--1763670000000-abc.jpg'];
  for (const uri of paths) { d.files.set(uri, 'keep'); scoped.removeCustomCover('book', uri); assert.equal(d.files.get(uri), 'keep'); }
  const owned = 'file:///docs/folio/accounts/account-A/covers/custom-book-1763670000000.jpg';
  d.files.set(owned, 'old custom cover'); assert.equal(scoped.removeCustomCover('book', owned), true); assert.ok(!d.files.has(owned));
});

test('invalid photo sources and empty copies cannot become saved cover paths', async () => {
  for (const uri of ['https://example.com/photo.jpg', 'file:///empty.jpg']) {
    const d = device(); d.files.set('file:///empty.jpg', '');
    await assert.rejects(d.store.persistCoverImage(uri, 'book'), /Could not save the selected photo/);
    assert.ok(![...d.files.keys()].some(file => file.includes('/covers/custom-')));
  }
});

test('a cover filename collision never overwrites or cleans up the pre-existing cover', async () => {
  const d = device({ fixedClock: true });
  const existing = 'file:///docs/folio/covers/custom-book--123-i.jpg';
  d.files.set(existing, 'current cover'); d.files.set('file:///picked/photo.jpg', 'new photo');
  await assert.rejects(d.store.persistCoverImage('file:///picked/photo.jpg', 'book'), /Could not save/);
  assert.equal(d.files.get(existing), 'current cover'); assert.ok(!d.deleted.includes(existing));
});

test('a failed partial cover cleanup is reported without deleting the original photo', async () => {
  const d = device({ fixedClock: true });
  d.files.set('file:///picked/photo.jpg', 'original photo');
  d.failingDeletes.add('file:///docs/folio/covers/custom-book--123-i.jpg'); d.setFailure('copy');
  await assert.rejects(d.store.persistCoverImage('file:///picked/photo.jpg', 'book'), /incomplete cover files could not be removed/);
  assert.equal(d.files.get('file:///picked/photo.jpg'), 'original photo');
});

test('book removal also rejects custom-cover paths owned by IDs with matching prefixes or different case', () => {
  const d = device(), scoped = d.store.createLocalStore('account-A');
  for (const name of ['custom-BOOK--123-abc.jpg', 'custom-book-123-1763670000000.jpg', 'custom-book--123--1763670000000-abc.jpg']) {
    const uri = `file:///docs/folio/accounts/account-A/covers/${name}`;
    d.files.set(uri, 'another book'); scoped.removeBookFiles('book', uri);
    assert.equal(d.files.get(uri), 'another book');
  }
});

test('original and parsed-file identifier collisions preserve the existing book and never overwrite its files', async () => {
  const d = device(); d.files.set('file:///picked.epub', 'new original');
  d.files.set('file:///docs/folio/books/same.epub', 'existing original'); d.files.set('file:///docs/folio/pages/same.json', 'existing reading text');
  await assert.rejects(d.store.persistBookFile('file:///picked.epub', 'same'), error => error instanceof helper.ImportCollisionError);
  assert.throws(() => d.store.savePages('same', pages), error => error instanceof helper.ImportCollisionError);
  assert.equal(d.files.get('file:///docs/folio/books/same.epub'), 'existing original'); assert.equal(d.files.get('file:///docs/folio/pages/same.json'), 'existing reading text');
  let cleanup = 0;
  const commit = createImportCommitter({ savePages: () => { throw new helper.ImportCollisionError('Existing file'); }, saveLibraryEntry: async () => {}, removeFiles: () => { cleanup++; return true; } });
  await assert.rejects(commit(book('same'), pages), error => error instanceof helper.ImportCollisionError); assert.equal(cleanup, 0);
});

test('SDK 57 copy completion is awaited before EPUB verification or cover publication',async()=>{
 const d=device(),copyGate=gate();d.control.copyGate=copyGate;d.files.set('file:///picked.epub','Complete source');d.files.set('file:///picked/photo.jpg','Complete photo');
 let bookDone=false,photoDone=false;
 const bookCopy=d.store.persistBookFile('file:///picked.epub','waiting').then(uri=>{bookDone=true;return uri;});
 const photoCopy=d.store.persistCoverImage('file:///picked/photo.jpg','waiting').then(uri=>{photoDone=true;return uri;});
 await new Promise(done=>setImmediate(done));assert.equal(bookDone,false);assert.equal(photoDone,false);assert.equal(d.files.has('file:///docs/folio/books/waiting.epub'),false);
 copyGate.resolve();assert.equal(await bookCopy,'file:///docs/folio/books/waiting.epub');assert.equal(d.files.get(await photoCopy),'Complete photo');
});

test('repair swaps only validated page text and rolls back on a failed library update', async () => {
  const d = device(), store = d.store.createLocalStore();
  const original = 'file:///docs/folio/books/new.epub', cache = store.getBookPagesLocation('new');
  d.files.set(cache, 'damaged'); d.files.set('file:///chosen', 'matching edition');
  await assert.rejects(store.repairPages('new', pages, 'file:///chosen', async () => { throw Error('write failed'); }), /write failed/);
  assert.equal(d.files.get(cache), 'damaged'); assert.equal(d.files.has(original), false);
  await store.repairPages('new', pages, 'file:///chosen', async uri => assert.equal(uri, original));
  assert.deepEqual(JSON.parse(d.files.get(cache)), pages);
  assert.equal(d.files.get(original), 'matching edition');
  assert.equal(d.files.get('file:///chosen'), 'matching edition');
  assert.equal(d.files.size, 3);
});

test('removing a book after cover replacement also removes its embedded thumbnail only', () => {
  const d = device(), cover = 'file:///docs/folio/covers/';
  d.files.set(cover+'new.jpg','old'); d.files.set(cover+'new2.jpg','other');
  assert.equal(d.store.removeBookFiles('new','https://example.com/image'), true);
  assert.equal(d.files.has(cover+'new.jpg'),false); assert.equal(d.files.get(cover+'new2.jpg'),'other');
});

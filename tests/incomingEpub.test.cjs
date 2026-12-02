const assert = require('node:assert/strict');
const { test } = require('node:test');
const path = require('node:path');
const { loadTypeScript } = require('./loadTypeScript.cjs');
const { importIncomingEpub } = loadTypeScript(path.resolve(__dirname, '../src/lib/incomingEpub.ts'));
const job = () => ({ id: '12345678-1234-1234-1234-123456789abc', name: 'Book.epub', uri: 'file:///private/incoming.epub' });
function fixture() {
  const book = { id: 'new-book', title: 'Book', author: 'Writer', documentFingerprint: 'edition', coverUrl: 'file:///private/new.jpg', currentPage: 7 };
  const books = [], removedBookIds = [], events = [], cleaned = [];
  let active = true, pending = false, failCommit = false, failAck = false, failPrepared = false;
  const deps = {
    active: () => active, wait: async () => {}, library: async () => ({ books: [...books], removedBookIds: [...removedBookIds] }),
    pending: async () => pending, verify: async value => !value.broken,
    parse: async () => { events.push('parse'); return { book: { ...book }, pages: [{ pageNumber: 1 }] }; },
    restore: async value => value,
    discard: value => { cleaned.push(value.id); return true; },
    prepared: async (item, value) => { if (failPrepared) throw Error('Inbox unavailable'); item.prepared = { id: value.id, coverUrl: value.coverUrl }; events.push('prepared'); },
    commit: async value => { events.push('commit'); books.push(value); if (failCommit) throw Error('Uncertain acknowledgement'); },
    acknowledge: async () => { events.push('ack'); if (failAck) throw Error('Inbox acknowledgement failed'); },
  };
  return { deps, books, removedBookIds, events, cleaned, book, setActive: value => { active = value; },
    pending: value => { pending = value; }, failCommit: value => { failCommit = value; }, failAck: value => { failAck = value; }, failPrepared: value => { failPrepared = value; } };
}
test('incoming EPUB acknowledgement follows the durable library commit', async () => {
  const f = fixture(); let release;
  const commit = f.deps.commit; f.deps.commit = async value => { await new Promise(done => { release = done; }); await commit(value); };
  const importing = importIncomingEpub(job(), f.deps); while (!release) await new Promise(done => setImmediate(done));
  assert.equal(f.events.includes('ack'), false); release();
  assert.deepEqual(await importing, { bookId: 'new-book', alreadyPresent: false });
  assert.deepEqual(f.events, ['parse', 'prepared', 'commit', 'ack']); assert.equal(f.books[0].currentPage, 7);
});
test('an interrupted acknowledgement reconciles the saved book without parsing or duplicating it', async () => {
  const f = fixture(), item = job(); f.failCommit(true);
  await assert.rejects(importIncomingEpub(item, f.deps), /Uncertain/);
  assert.deepEqual(f.cleaned, []); assert.equal(f.events.includes('ack'), false);
  f.failCommit(false); f.events.length = 0;
  assert.deepEqual(await importIncomingEpub(item, f.deps), { bookId: 'new-book', alreadyPresent: true });
  assert.deepEqual(f.events, ['ack']); assert.equal(f.books.length, 1);
});
test('original-byte duplicates retain their identity and remove only the unused new copy', async () => {
  const f = fixture(); f.books.push({ ...f.book, id: 'existing', title: 'My renamed book', currentPage: 21 });
  const result = await importIncomingEpub(job(), f.deps);
  assert.deepEqual(result, { bookId: 'existing', alreadyPresent: true }); assert.deepEqual(f.cleaned, ['new-book']);
  assert.equal(f.books[0].currentPage, 21); assert.equal(f.events.includes('commit'), false);
});
test('same titles with different source bytes are distinct books; unreadable duplicates do not claim success', async () => {
  const f = fixture(); f.books.push({ ...f.book, id: 'different', documentFingerprint: 'other' }, { ...f.book, id: 'missing', broken: true });
  assert.equal((await importIncomingEpub(job(), f.deps)).bookId, 'new-book'); assert.equal(f.books.length, 3);
});
test('changing reading space during parsing cleans the draft without committing or consuming the shared file', async () => {
  const f = fixture(), parse = f.deps.parse;
  f.deps.parse = async () => { const value = await parse(); f.setActive(false); return value; };
  await assert.rejects(importIncomingEpub(job(), f.deps), /reading space changed/);
  assert.deepEqual(f.cleaned, ['new-book']); assert.deepEqual(f.events, ['parse']);
});
test('pending recovery and a removed prepared book cannot be overwritten or resurrected', async () => {
  const f = fixture(); f.pending(true);
  await assert.rejects(importIncomingEpub(job(), f.deps), /earlier import/); assert.deepEqual(f.events, []);
  const item = { ...job(), prepared: { id: 'deleted', coverUrl: '' } }; f.removedBookIds.push('deleted');
  assert.equal(await importIncomingEpub(item, f.deps), null); assert.deepEqual(f.events, ['ack']);
});
test('native staging errors, unsupported URLs and unreadable prepared copies keep the source available', async () => {
  const f = fixture();
  await assert.rejects(importIncomingEpub({ ...job(), error: 'Too large' }, f.deps), /Too large/);
  await assert.rejects(importIncomingEpub({ ...job(), uri: 'https://example.com/book.epub' }, f.deps), /unavailable/);
  f.books.push({ ...f.book, broken: true });
  await assert.rejects(importIncomingEpub({ ...job(), prepared: { id: f.book.id, coverUrl: '' } }, f.deps), /reading copy restored/);
  assert.deepEqual(f.events, []);
});
test('a failed prepared record cleans an uncommitted draft, while a failed final ack retains saved files', async () => {
  const f = fixture(); f.failPrepared(true);
  await assert.rejects(importIncomingEpub(job(), f.deps), /Inbox unavailable/); assert.deepEqual(f.cleaned, ['new-book']); assert.equal(f.books.length, 0);
  const saved = fixture(), item = job(); saved.failAck(true);
  await assert.rejects(importIncomingEpub(item, saved.deps), /acknowledgement failed/); assert.deepEqual(saved.cleaned, []); assert.equal(saved.books.length, 1);
  saved.failAck(false); saved.events.length = 0; await importIncomingEpub(item, saved.deps); assert.deepEqual(saved.events, ['ack']);
});

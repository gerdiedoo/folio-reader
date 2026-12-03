const assert = require('node:assert/strict');
const { test } = require('node:test');
const path = require('node:path');
const { loadTypeScript } = require('./loadTypeScript.cjs');
const { annaArchiveSearchUrl, archiveAddress, createArchiveAddressStore } = loadTypeScript(path.resolve(__dirname, '../src/lib/externalBookSearch.ts'));
test('external book search encodes title and author as a query rather than URL instructions', () => {
 const url = new URL(annaArchiveSearchUrl({ title: '  山 & Sea?   #1 ', author: '李 / Smith' }));
 assert.equal(url.origin, 'https://annasarchive.io'); assert.equal(url.pathname, '/search');
 assert.equal(url.searchParams.get('q'), '山 & Sea? #1 李 / Smith'); assert.equal(url.hash, ''); assert.equal(url.searchParams.size, 1);
});
test('unknown authors are omitted, empty titles rejected and long Unicode queries remain valid', () => {
 assert.equal(new URL(annaArchiveSearchUrl({ title: 'Book', author: 'Unknown Author' })).searchParams.get('q'), 'Book');
 assert.throws(() => annaArchiveSearchUrl({ title: ' ', author: 'Writer' }), /needs a title/);
 const query = new URL(annaArchiveSearchUrl({ title: '📚'.repeat(500), author: '' })).searchParams.get('q'); assert.equal([...query].length, 400);
});

test('the user can select either domain or another HTTPS root without changing the book query', () => {
 for (const address of ['https://annasarchive.io/', 'https://annas-archive.org', 'https://books.example.org/']) {
  const url = new URL(annaArchiveSearchUrl({ title: 'A Book', author: 'An Author' }, address));
  assert.equal(url.origin, new URL(address).origin); assert.equal(url.pathname, '/search');
  assert.equal(url.searchParams.get('q'), 'A Book An Author');
 }
 assert.equal(archiveAddress(' annasarchive.io/ '), 'https://annasarchive.io');
 for (const address of ['http://example.org', 'javascript:alert(1)', 'https://user:secret@example.org', 'https://example.org/search?q=old', 'https://example.org/#test', 'https://example.org/subpath']) assert.throws(() => archiveAddress(address));
});
test('chosen addresses survive a fresh store and uncertain writes never claim success', async () => {
 let value = null, ignore = false;
 const storage = { loadJSONStrict: async () => value, saveJSONStrict: async (_, next) => { if (!ignore) value = next; } };
 const store = createArchiveAddressStore(storage);
 assert.equal(await store.load(), 'https://annasarchive.io');
 await store.save('https://annas-archive.org/');
 assert.equal(await createArchiveAddressStore(storage).load(), 'https://annas-archive.org');
 ignore = true; await assert.rejects(store.save('https://books.example.org'), /confirmed/);
 value = 'javascript:alert(1)'; await assert.rejects(store.load());
});

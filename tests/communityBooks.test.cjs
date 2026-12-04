const assert = require('node:assert/strict');
const { test } = require('node:test');
const { loadTypeScript } = require('./loadTypeScript.cjs');
const { sharedBook, catalogCommunityKey } = loadTypeScript(require.resolve('../src/lib/communityBooks.ts'));

const work = { id: 'openlibrary-OL123W', title: 'Fables', author: 'A. Writer', epubUrl: '' };
const edition = { ...work, id: 'gutenberg-456', discoveryWorkId: work.id };
const imported = { id: 'epub-local', title: 'Fables', author: 'A. Writer', documentFingerprint: 'a'.repeat(64),
  fileLocation: 'file:///private/book.epub', annotation: 'private', coverUrl: 'file:///private/cover.jpg' };
test('Browse, new downloads and pre-existing Library mappings resolve the same review thread', () => {
  const book = sharedBook(work);
  assert.deepEqual(sharedBook(edition), book);
  assert.deepEqual(sharedBook({ ...imported, communityKey: catalogCommunityKey(edition) }), book);
  const oldMap = { [edition.id]: imported.id, [work.id]: imported.id };
  assert.deepEqual(sharedBook(imported, oldMap), book);
  assert.deepEqual(sharedBook({ ...imported, id: 'copy', readingCopyOf: imported.id }, oldMap), book);
});
test('imported books share only an edition key, title and author and retain identity after editing', () => {
  const book = sharedBook(imported);
  assert.deepEqual(book, { title: imported.title, author: imported.author, book_key: 'epub-' + imported.documentFingerprint });
  assert.equal(sharedBook({ ...imported, title: 'My title', author: 'Updated author' }).book_key, book.book_key);
  assert.notEqual(sharedBook({ ...imported, documentFingerprint: 'b'.repeat(64) }).book_key, book.book_key);
});

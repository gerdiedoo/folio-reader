const assert = require('node:assert/strict');
const { test } = require('node:test');
const path = require('node:path');
const { loadTypeScript } = require('./loadTypeScript.cjs');
const { annaArchiveSearchUrl } = loadTypeScript(path.resolve(__dirname, '../src/lib/externalBookSearch.ts'));
test('external book search encodes title and author as a query rather than URL instructions', () => {
 const url = new URL(annaArchiveSearchUrl({ title: '  山 & Sea?   #1 ', author: '李 / Smith' }));
 assert.equal(url.origin, 'https://annas-archive.org'); assert.equal(url.pathname, '/search');
 assert.equal(url.searchParams.get('q'), '山 & Sea? #1 李 / Smith'); assert.equal(url.hash, ''); assert.equal(url.searchParams.size, 1);
});
test('unknown authors are omitted, empty titles rejected and long Unicode queries remain valid', () => {
 assert.equal(new URL(annaArchiveSearchUrl({ title: 'Book', author: 'Unknown Author' })).searchParams.get('q'), 'Book');
 assert.throws(() => annaArchiveSearchUrl({ title: ' ', author: 'Writer' }), /needs a title/);
 const query = new URL(annaArchiveSearchUrl({ title: '📚'.repeat(500), author: '' })).searchParams.get('q'); assert.equal([...query].length, 400);
});

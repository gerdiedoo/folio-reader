const assert = require('node:assert/strict');
const { test } = require('node:test');
const { loadTypeScript: load } = require('./loadTypeScript.cjs');
const { EPUB_SOURCE_IDS, epubSourcePreferences, createEpubSourcePreferencesStore } = load('./src/lib/epubSourcePreferences.ts');
const { chapterBannerLabel } = load('./src/lib/bookChapters.ts');

test('source choices default to existing providers and retain an explicit whitelist, including all off', () => {
  assert.deepEqual(epubSourcePreferences(null).enabled, EPUB_SOURCE_IDS);
  assert.deepEqual(epubSourcePreferences({version:1, enabled:['standard','standard','future-provider','openlibrary']}).enabled, ['standard']);
  assert.deepEqual(epubSourcePreferences({version:1, enabled:[]}).enabled, []);
  for (const value of [{}, {version:2,enabled:['standard']}, {version:1,enabled:'standard'}, {version:1,enabled:[1]}, undefined]) assert.throws(() => epubSourcePreferences(value));
});
test('source choices survive reopening, remain scoped, and reject failed or unconfirmed writes', async () => {
  const values = new Map(); const storage = scope => ({loadJSONStrict:async key=>values.get(`${scope}:${key}`)??null,saveJSONStrict:async(key,value)=>values.set(`${scope}:${key}`,structuredClone(value))});
  await createEpubSourcePreferencesStore(storage('guest')).save({version:1,enabled:['standard']});
  assert.deepEqual((await createEpubSourcePreferencesStore(storage('guest')).load()).enabled,['standard']);
  assert.deepEqual((await createEpubSourcePreferencesStore(storage('account')).load()).enabled,EPUB_SOURCE_IDS);
  await createEpubSourcePreferencesStore(storage('guest')).save({version:1,enabled:[]});
  assert.deepEqual((await createEpubSourcePreferencesStore(storage('guest')).load()).enabled,[]);
  await assert.rejects(createEpubSourcePreferencesStore({...storage('guest'),saveJSONStrict:async()=>{throw Error('Full');}}).save({version:1,enabled:['standard']}),/Full/);
  await assert.rejects(createEpubSourcePreferencesStore({...storage('guest'),saveJSONStrict:async()=>{}}).save({version:1,enabled:['standard']}),/confirmed/);
  await assert.rejects(createEpubSourcePreferencesStore({...storage('guest'),loadJSONStrict:async()=>{throw Error('Unavailable');}}).load(),/Unavailable/);
});
test('decorative chapter labels preserve original numbers, parts, front matter and written chapter names', () => {
  for (const [title,expected] of [['Chapter 1: Helldiver','Chapter 1'],['Part II: Reborn','Part II'],['1 · First light','1'],['Contents','Contents'],['Acknowledgments','Acknowledgments'],['Chapter Twenty One: Home','Chapter Twenty One'],['The Journey: Home','The Journey: Home']]) assert.equal(chapterBannerLabel(title),expected);
});

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { loadTypeScript } = require('./loadTypeScript.cjs');
const { annaArchiveSearchUrl, archiveAddress, createArchiveAddressStore, parseArchiveDirectory, findArchiveAddresses } = loadTypeScript('./src/lib/externalBookSearch.ts');
const first='https://annas-archive.test',second='https://books.example.org';
function fixture(legacy=null){
 const values=new Map(legacy===null?[]:[['externalBookSearchAddress',legacy]]);
 const storage={loadJSONStrict:async key=>structuredClone(values.get(key)??null),saveJSONStrict:async(key,value)=>{values.set(key,structuredClone(value));}};
 return {values,storage,store:createArchiveAddressStore(storage)};
}
test('external book search encodes title and author without URL instructions and requires an explicit address',()=>{
 const url=new URL(annaArchiveSearchUrl({title:'  山 & Sea?   #1 ',author:'李 / Smith'},first));
 assert.equal(url.origin,first);assert.equal(url.pathname,'/search');assert.equal(url.searchParams.get('q'),'山 & Sea? #1 李 / Smith');assert.equal(url.hash,'');assert.equal(url.searchParams.size,1);
 assert.throws(()=>annaArchiveSearchUrl({title:'Book',author:'Writer'}),/HTTPS address/);
 assert.equal(new URL(annaArchiveSearchUrl({title:'Book',author:'Unknown Author'},first)).searchParams.get('q'),'Book');
 assert.throws(()=>annaArchiveSearchUrl({title:' ',author:'Writer'},first),/needs a title/);
 assert.equal([...new URL(annaArchiveSearchUrl({title:'📚'.repeat(500),author:''},first)).searchParams.get('q')].length,400);
});
test('addresses are normalized HTTPS roots without paths, credentials or active URL instructions',()=>{
 assert.equal(archiveAddress(' Books.Example.org/ '),second);
 for(const address of ['http://example.org','javascript:alert(1)','https://user:secret@example.org','https://example.org/search?q=old','https://example.org/#test','https://example.org/subpath'])assert.throws(()=>archiveAddress(address));
});
test('old presets disappear, a custom legacy address migrates, and no default search domain is chosen',async()=>{
 assert.deepEqual((await fixture().store.load()).addresses,[]);
 for(const address of ['https://annasarchive.io','https://annas-archive.org/'])assert.deepEqual(await fixture(address).store.load(),{version:1,addresses:[],selected:null});
 const f=fixture('https://annas-archive.gl/');assert.deepEqual(await f.store.load(),{version:1,addresses:['https://annas-archive.gl'],selected:'https://annas-archive.gl'});
 await f.store.remove('https://annas-archive.gl');assert.deepEqual(await createArchiveAddressStore(f.storage).load(),{version:1,addresses:[],selected:null});
});
test('saving appends selectable rows, deduplicates, persists selection, and removing the active address never picks another site',async()=>{
 const f=fixture();await f.store.save(first);await f.store.save(second);await f.store.save(first+'/');
 let saved=await createArchiveAddressStore(f.storage).load();assert.deepEqual(saved.addresses,[first,second]);assert.equal(saved.selected,first);
 await f.store.select(second);assert.equal((await f.store.load()).selected,second);
 await f.store.remove(second);saved=await f.store.load();assert.deepEqual(saved.addresses,[first]);assert.equal(saved.selected,null);
 await f.store.select(first);await f.store.remove(first);assert.deepEqual((await f.store.load()).addresses,[]);await assert.rejects(f.store.select(first),/no longer saved/);
});
test('separate controllers serialize address edits and reading spaces keep separate lists',async()=>{
 const f=fixture(),g=fixture();await Promise.all([f.store.save(first),createArchiveAddressStore(f.storage).save(second)]);
 assert.deepEqual((await f.store.load()).addresses,[first,second]);assert.deepEqual((await g.store.load()).addresses,[]);
});
test('unconfirmed writes and malformed lists fail without silently selecting a fallback domain',async()=>{
 const f=fixture();f.storage.saveJSONStrict=async()=>{};await assert.rejects(f.store.save(first),/confirmed/);
 for(const value of [{version:2,addresses:[],selected:null},{version:1,addresses:[first],selected:second},{version:1,addresses:['javascript:alert(1)'],selected:null}]){
  f.values.set('externalBookSearchAddresses',value);await assert.rejects(f.store.load());
 }
});
test('directory parsing reads only actual Anna-brand HTTPS links and ignores unsafe or unrelated links',()=>{
 const html='<a href="https://annas-archive.test/search?q=x">Anna</a><a href="https://annasarchive.example/">Anna</a><a href="https://annas-archive.test/">Duplicate</a><a href="https://libgen.test/">Other source</a><a href="https://annas-archive.test.evil.example/">Wrong host</a><a href="https://user:secret@annas-archive.example/">Credential URL</a><a href="http://annas-archive.example/">HTTP</a>';
 assert.deepEqual(parseArchiveDirectory(html),['https://annas-archive.test','https://annasarchive.example']);
 assert.deepEqual(parseArchiveDirectory('<p>annas-archive.test</p><p>annasarchive.example</p>'),[first,'https://annasarchive.example']);
 assert.deepEqual(parseArchiveDirectory('<script type="application/json">{"site":"https:\\/\\/annas-archive.test/"}</script>'),[first]);
 for(const html of ['<p>Service unavailable</p>','<a href="javascript:alert(1)">Anna</a>','x'.repeat(2*1024*1024+1)])assert.throws(()=>parseArchiveDirectory(html));
});
test('directory discovery requests open-slum.org only and propagates cancellation without guessed addresses',async()=>{
 const original=global.fetch,calls=[];
 global.fetch=async(url,options)=>{calls.push({url,options});return {ok:true,text:async()=>'<a href="https://annas-archive.test/">Anna</a>'};};
 try {
  assert.deepEqual(await findArchiveAddresses(),[first]);assert.equal(calls.length,1);assert.equal(calls[0].url,'https://open-slum.org/');
  const controller=new AbortController();controller.abort();await assert.rejects(findArchiveAddresses(controller.signal));assert.equal(calls.length,1);
 } finally {global.fetch=original;}
});

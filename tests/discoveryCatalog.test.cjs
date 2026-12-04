const assert = require('node:assert/strict');
const { test } = require('node:test');
const { loadTypeScript } = require('./loadTypeScript.cjs');
const { createDiscoveryCatalog } = loadTypeScript('./src/lib/discoveryCatalog.ts');
const { createOpenLibraryRequest } = loadTypeScript('./src/lib/openLibraryRequest.ts');
const { CatalogError } = loadTypeScript('./src/lib/catalogRequest.ts');
const { parseDiscoveryPage, discoverySearchUrl, discoveryLandingUrl, parseDiscoveryLanding, matchingDiscoveryWork, mergeDiscoveryBooks, discoveryWorkDetails, openLibraryCover } = loadTypeScript('./src/lib/openLibraryMetadata.ts');
const flush = () => new Promise(resolve => setImmediate(resolve));
const doc = (id = 1, patch = {}) => ({ key: `/works/OL${id}W`, title: 'Frankenstein', author_name: ['Mary Shelley'], cover_i: 42, first_publish_year: 1818, edition_count: 120, ...patch });
const metadata = docs => ({ numFound: docs.length, docs });
const work = patch => ({ ...parseDiscoveryPage(metadata([doc()])).books[0], ...patch });
const edition = (source = 'gutenberg', patch = {}) => ({ id: `${source}-1`, source, title: 'Frankenstein', author: 'Mary Shelley', coverUrl: 'https://provider.example/cover.jpg', epubUrl: '', downloads: 0, subjects: [], ...patch });
function fixture(overrides = {}, clock) {
 const events = [];
 const deps = {
  metadata: async (url, signal) => { events.push(['metadata',url,signal]); return new URL(url).pathname.startsWith('/trending/') ? {works:[doc()]} : metadata([doc()]); },
  search: async (opts, signal) => { events.push(['search',opts,signal]); return { books: [edition(opts.source)], hasMore: false, total: 1 }; },
  details: async (book, signal) => { events.push(['details',book,signal]); return book; },
  links: async (book, signal) => { events.push(['links',book,signal]); return ['https://provider.example/book.epub']; }, ...overrides,
 };
 return { events, deps, ...createDiscoveryCatalog(deps, clock) };
}
test('catalog search contains contemporary metadata-only works without requiring public scans or an EPUB', async () => {
 const f = fixture({ metadata: async () => ({ docs: [doc(1,{title:'A contemporary book',first_publish_year:2024,ebook_access:'no_ebook',ia:[]})], numFound:1000000 }) });
 const page = await f.search({query:'A contemporary book'}); assert.equal(page.books.length,1); assert.equal(page.total,1000000); assert.equal(page.hasMore,true);
 assert.equal(page.books[0].publicationYear,2024); assert.equal(page.books[0].epubUrl,''); assert.deepEqual(page.books[0].epubEditions,[]);
 const url = new URL(discoverySearchUrl('', '', 1)); assert.equal(url.searchParams.get('q'),'*:*'); assert.doesNotMatch(url.search,/public_scan|ebook_access/);
 assert.equal(new URL(discoverySearchUrl('作者 OR *:*', '', 2,'descending')).searchParams.get('sort'),'new');
 assert.ok(new URL(discoverySearchUrl('作者 OR *:*', '', 2)).searchParams.get('q').includes('作者'));
 assert.equal(f.events.length,0);
});
test('Open Library covers use checked numeric IDs and 404 for missing images; metadata parsing validates works', () => {
 assert.equal(openLibraryCover(42),'https://covers.openlibrary.org/b/id/42-L.jpg?default=false');
 for (const id of [0,-1,'42',Infinity,1.5]) assert.equal(openLibraryCover(id),'');
 const p = parseDiscoveryPage(metadata([doc(1,{cover_i:0}),doc(2,{cover_i:99})])); assert.equal(p.books[0].coverUrl,''); assert.match(p.books[1].coverUrl,/99-L/);
 assert.throws(()=>parseDiscoveryPage({docs:[{key:'/books/OL1M',title:'Edition'}],numFound:1}));
 assert.throws(()=>parseDiscoveryPage({docs:[],numFound:'1'}));
 const detailed=discoveryWorkDetails({key:'/works/OL1W',description:{value:'<p>Book description.</p>'},covers:[-1,88],subjects:['Fiction']},work({coverUrl:''}));
 assert.match(detailed.coverUrl,/88-L/); assert.equal(detailed.description,'<p>Book description.</p>');
 assert.throws(()=>discoveryWorkDetails({key:'/works/OL2W'},work()));
});
test('matching rejects shared titles with different authors and incompatible subtitles or volumes', () => {
 assert.equal(matchingDiscoveryWork(work(),edition('standard',{title:'Frankenstein; or, The Modern Prometheus',author:'Shelley, Mary, 1797–1851'})),true);
 assert.equal(matchingDiscoveryWork(work(),edition('gutenberg',{author:'John Smith'})),false);
 assert.equal(matchingDiscoveryWork(work(),edition('gutenberg',{author:'Unknown Author'})),false);
 assert.equal(matchingDiscoveryWork(work({title:'The City: New York'}),edition('gutenberg',{title:'The City: Paris'})),false);
 assert.equal(matchingDiscoveryWork(work({title:'The City: Volume 1'}),edition('gutenberg',{title:'The City: Volume 2'})),false);
 assert.equal(matchingDiscoveryWork(work({title:'Pride & Prejudice',author:'Jane Austen',authors:['Jane Austen']}),edition('standard',{title:'Pride and Prejudice',author:'Austen, Jane'})),true);
});
test('source filters query the actual provider, batch Open Library metadata, merge editions and retain its pagination', async () => {
 const seed=edition(), other=edition('gutenberg',{id:'gutenberg-2',author:'Mary Wollstonecraft Shelley'});
 const f=fixture({search:async opts=>{assert.equal(opts.source,'gutenberg');return {books:[seed,other],hasMore:true,total:900};}});
 const page=await f.search({source:'gutenberg',query:'Frankenstein',page:2});
 assert.equal(page.books.length,1); assert.equal(page.books[0].id,'openlibrary-OL1W'); assert.equal(page.books[0].epubEditions.length,2);
 assert.match(page.books[0].coverUrl,/covers.openlibrary.org/); assert.equal(page.hasMore,true); assert.equal(page.total,null);
 assert.match(page.notice,/Availability is checked/); assert.equal(f.events.filter(e=>e[0]==='metadata').length,1);
 const merged=mergeDiscoveryBooks([page.books[0]],[{...page.books[0],epubEditions:[edition('standard')]}]); assert.equal(merged[0].epubEditions.length,3);
});
test('unmatched and failed Open Library enrichment keeps usable source titles with typography covers', async () => {
 for(const failure of [false,true]) {
  const f=fixture({metadata:async()=>{if(failure)throw new CatalogError('network');return metadata([doc(1,{author_name:['A different author']})]);}});
  const page=await f.search({source:'standard'}); assert.equal(page.books[0].id,'standard-1'); assert.equal(page.books[0].coverUrl,''); assert.equal(page.books[0].catalogKind,'work');
  assert.equal(page.books[0].epubEditions.length,1); if(failure)assert.match(page.notice,/Open Library is unavailable/);
 }
});
test('a metadata-only book opens its description without searching or requiring an EPUB', async () => {
 const f=fixture({metadata:async url=>{assert.equal(url,'https://openlibrary.org/works/OL1W.json');return {key:'/works/OL1W',description:'A description.'};}});
 assert.equal((await f.details(work())).description,'A description.'); assert.equal(f.events.length,0);
});
test('availability matches work and author, verifies source links, and distinguishes source outages from no match', async () => {
 const f=fixture(); const available=await f.checkSource(work(),'standard'); assert.equal(available.state,'available'); assert.equal(available.editions[0].source,'standard');
 assert.ok(f.events.some(e=>e[0]==='links'));
 const mismatch=fixture({search:async()=>({books:[edition('standard',{author:'Someone else'})],hasMore:false,total:1})});
 assert.equal((await mismatch.checkSource(work(),'standard')).state,'not-found'); assert.equal(mismatch.events.length,0);
 const offline=fixture({search:async()=>{throw new CatalogError('network');}}); assert.equal((await offline.checkSource(work(),'archive')).state,'error');
 const unavailable=fixture({links:async()=>{throw new CatalogError('unavailable');}}); assert.equal((await unavailable.checkSource(work(),'archive')).state,'not-found');
 const broken=fixture({links:async()=>{throw new CatalogError('service',503);}}); assert.equal((await broken.checkSource(work(),'archive')).state,'error');
});
test('known source editions can match anonymous works, and Archive candidates must belong to the linked work', async () => {
 const seed=edition('gutenberg',{author:'Unknown Author'}), w=work({author:'Unknown Author',authors:[],epubEditions:[seed]});
 assert.equal((await fixture().checkSource(w,'gutenberg')).state,'available');
 const f=fixture(); assert.equal((await f.checkSource(work({archiveIds:['linked-id']}),'archive')).state,'available');
 assert.equal(f.events.some(e=>e[0]==='search'),false); assert.equal(f.events.find(e=>e[0]==='details')[1].id,'archive-linked-id');
});
test('Google access is reader-specific, missing keys need setup, and changing a key never reuses an availability result', async () => {
 const keys=[]; const f=fixture({search:async opts=>{keys.push(opts.googleBooksKey);return {books:[edition('google')],hasMore:false,total:1};}});
 assert.equal((await f.checkSource(work(),'google')).state,'key-required'); assert.equal(keys.length,0);
 await f.checkSource(work(),'google',undefined,{googleBooksKey:'reader-one-synthetic'});
 await f.checkSource(work(),'google',undefined,{googleBooksKey:'reader-two-synthetic'});
 assert.deepEqual(keys,['reader-one-synthetic','reader-two-synthetic']);
});
test('unavailable candidates do not hide a later compatible edition, and source checks are bounded', async () => {
 let links=0;
 const f=fixture({search:async()=>({books:Array.from({length:20},(_,i)=>edition('standard',{id:`standard-${i}`})),hasMore:false,total:20}),links:async()=>{links++;if(links===1)throw new CatalogError('unavailable');return ['https://standardebooks.org/book.epub'];}});
 const result=await f.checkSource(work(),'standard');assert.equal(result.editions.length,2);assert.equal(links,3);
});
test('cancelled metadata or provider checks cannot return late catalog or availability results', async () => {
 let finish; const controller=new AbortController();
 const f=fixture({search:async()=>new Promise(resolve=>{finish=resolve;})});
 const pending=f.checkSource(work(),'standard',controller.signal);await flush();controller.abort();finish({books:[edition('standard')],hasMore:false,total:1});
 await assert.rejects(pending,{name:'AbortError'});
 const pre=new AbortController();pre.abort();await assert.rejects(f.search({},pre.signal),{name:'AbortError'});
});
test('Open Library request slots are paced and cached without caching cancelled responses', async () => {
 let now=0;const timers=[],calls=[];
 const request=createOpenLibraryRequest(async (...args)=>{calls.push(args);return {key:args[0]};},()=>now,(fn,ms)=>{timers.push({fn,ms});return 1;});
 assert.deepEqual(await request('first'),{key:'first'});await request('first');assert.equal(calls.length,1);assert.equal(calls[0][3],1);
 const controller=new AbortController();const second=request('second',controller.signal);await flush();assert.equal(timers[0].ms,1100);
 controller.abort();await assert.rejects(second,{name:'AbortError'});now+=1100;timers.shift().fn();await flush();assert.equal(calls.length,1);
 assert.deepEqual(await request('third'),{key:'third'});assert.equal(calls.length,2);
 now+=120001;await request('first');assert.equal(calls.length,3);
});

test('explicit catalog queries retain small pages and disable spelling suggestions',()=>{
 const blank=new URL(discoverySearchUrl('','',1));assert.equal(blank.searchParams.get('limit'),'18');assert.equal(blank.searchParams.get('sort'),'editions');assert.equal(blank.searchParams.get('spellcheck_count'),'0');
 const query=new URL(discoverySearchUrl('Frankenstein','',1));assert.equal(query.searchParams.has('sort'),false);assert.equal(query.searchParams.get('spellcheck_count'),'0');
});
test('cached Open Library results appear before refresh and survive a timeout with an explicit retry notice',async()=>{
 let fail;const cached={books:[work()],hasMore:true,total:100};let preview,writes=0;
 const f=fixture({metadata:async()=>new Promise((_resolve,reject)=>{fail=reject;})});
 const promise=f.search({cache:{read:async()=>({page:cached,savedAt:Date.UTC(2026,10,26)}),write:async()=>{writes++;}},onCached:page=>{preview=page;}});await flush();assert.equal(preview.books[0].id,'openlibrary-OL1W');assert.match(preview.notice,/checking for updates/);
 fail(new CatalogError('timeout'));const result=await promise;assert.equal(result.books[0].id,'openlibrary-OL1W');assert.equal(result.noticeKind,'recovery');assert.match(result.notice,/Showing saved books/);assert.equal(writes,0);
});
test('successful refresh replaces saved results and optional cache write failure cannot fail a live search',async()=>{
 const f=fixture({metadata:async()=>({works:[doc(2)]})});let preview,written;
 const result=await f.search({cache:{read:async()=>({page:{books:[work()],hasMore:false,total:1},savedAt:1}),write:async(url,page)=>{written=page;throw Error('Disk full');}},onCached:page=>{preview=page;}});await flush();
 assert.equal(preview.books[0].id,'openlibrary-OL1W');assert.equal(result.books[0].id,'openlibrary-OL2W');assert.equal(written.books[0].id,'openlibrary-OL2W');assert.equal(result.notice,undefined);
});
test('no cache means a live timeout stays an error, and cancellation cannot display stale saved data',async()=>{
 const f=fixture({metadata:async()=>{throw new CatalogError('timeout');}});await assert.rejects(f.search({}),{kind:'timeout'});
 let release,previews=0;const ctrl=new AbortController();const pending=f.search({cache:{read:async()=>new Promise(resolve=>{release=resolve;}),write:async()=>{}},onCached:()=>{previews++;}},ctrl.signal);
 await flush();ctrl.abort();release({page:{books:[work()],hasMore:false,total:1},savedAt:1});await assert.rejects(pending,{name:'AbortError'});assert.equal(previews,0);
});
test('Open Library uses its own 25-second deadline and retries transient network failures in paced slots',async()=>{
 let now=0,calls=0;const timers=[];
 const request=createOpenLibraryRequest(async(...args)=>{calls++;assert.equal(args[3],1);assert.equal(args[4],25000);if(calls===1)throw new CatalogError('network');return 'ok';},()=>now,(fn,ms)=>{timers.push({fn,ms});return 1;});
 const pending=request('network');await flush();assert.equal(calls,1);assert.equal(timers[0].ms,1100);now+=1100;timers.shift().fn();assert.equal(await pending,'ok');assert.equal(calls,2);
 for(const kind of ['timeout','rate','invalid']){let attempts=0;const one=createOpenLibraryRequest(async()=>{attempts++;throw new CatalogError(kind);});await assert.rejects(one(kind),{kind});assert.equal(attempts,1);}
});

test('the real phone-browser Open Library response parses correctly and matches its shorter source title',()=>{
 // Fields copied from the user's successful one-result response; the long Archive
 // list is shortened because parsing retains at most three identifiers.
 const live={numFound:3384,start:0,numFoundExact:true,num_found:3384,q:'frankenstein',offset:null,docs:[{
  author_key:['OL25342A'],author_name:['Mary Shelley'],cover_edition_key:'OL35649409M',cover_height:500,cover_i:12356249,cover_width:343,
  ebook_access:'public',edition_count:2187,first_publish_year:1818,has_fulltext:true,
  ia:['frankensteinormo00shel_8','cu31924105428902','ghostseer01schiuoft','frankensteinormo00shel_9'],
  key:'/works/OL450063W',language:['spa','ger','por','fre','rus','ita','dut','eng','chi'],lending_edition_s:'OL26683337M',
  lending_identifier_s:'frankensteinormo00shel_8',public_scan_b:true,title:'Frankenstein; or, The Modern Prometheus',
  id_standard_ebooks:['mary-shelley/frankenstein','mary-shelley/frankenstein'],
 }]};
 const parsed=parseDiscoveryPage(live).books[0];assert.equal(parsed.id,'openlibrary-OL450063W');assert.equal(parsed.author,'Mary Shelley');
 assert.equal(parsed.title,'Frankenstein; or, The Modern Prometheus');assert.match(parsed.coverUrl,/12356249-L\.jpg\?default=false$/);
 assert.equal(parsed.archiveIds.length,3);assert.equal(parsed.editionCount,2187);assert.equal(matchingDiscoveryWork(parsed,edition('standard')),true);
});

test('opening All books uses the recent trending endpoint instead of a match-all search',async()=>{
 const f=fixture();const result=await f.search({});const request=new URL(f.events[0][1]);
 assert.equal(request.pathname,'/trending/now.json');assert.equal(request.searchParams.has('q'),false);assert.equal(request.searchParams.get('limit'),'18');
 assert.equal(result.books.length,1);assert.equal(result.collection,'trending');assert.equal(result.total,null);
 assert.equal(new URL(discoveryLandingUrl(2)).searchParams.get('page'),'2');
});
test('trending pagination uses real page parameters and distinguishes a full page from the end',async()=>{
 const calls=[];const f=fixture({metadata:async url=>{calls.push(new URL(url));return {query:'/trending/now',works:calls.length===1?Array.from({length:18},(_,i)=>doc(i+1)):[doc(19)]};}});
 const first=await f.search({page:1});const next=await f.search({page:2});assert.equal(first.hasMore,true);assert.equal(next.hasMore,false);
 assert.equal(calls[0].searchParams.get('page'),null);assert.equal(calls[1].searchParams.get('page'),'2');assert.equal(next.books[0].id,'openlibrary-OL19W');
 const empty=parseDiscoveryLanding({query:'/trending/now',works:[]});assert.equal(empty.hasMore,false);assert.deepEqual(empty.books,[]);
});
test('trending accepts compatible author/cover fields and rejects invalid responses without inventing works',()=>{
 const page=parseDiscoveryLanding({works:[{key:'/works/OL1W',title:'A book',authors:[{name:'An Author'}],cover_id:123}]});
 assert.equal(page.books[0].author,'An Author');assert.match(page.books[0].coverUrl,/123-L/);assert.equal(page.total,null);
 for(const value of [null,{docs:[]},{works:[{key:'/books/OL1M',title:'Wrong type'}]},{works:[{}]}])assert.throws(()=>parseDiscoveryLanding(value));
});
test('an unavailable recent feed can use the daily feed, never a whole-catalog search',async()=>{
 const calls=[];const f=fixture({metadata:async url=>{calls.push(url);if(calls.length===1)throw new CatalogError('unavailable',404);return {query:'/trending/daily',works:[doc()]};}});
 assert.equal((await f.search({})).books.length,1);assert.equal(new URL(calls[0]).pathname,'/trending/now.json');assert.equal(new URL(calls[1]).pathname,'/trending/daily.json');
 assert.equal(calls.some(url=>new URL(url).pathname==='/search.json'),false);
});
test('typing a search or selecting a subject/newest still queries the full Open Library search API',async()=>{
 for(const opts of [{query:'Harry Potter'},{topic:'poetry'},{sort:'descending'}]){
  const f=fixture();await f.search(opts);const url=new URL(f.events[0][1]);assert.equal(url.pathname,'/search.json');
 }
});
test('cancelled trending results cannot populate the catalog or its persistent cache',async()=>{
 let finish,writes=0;const ctrl=new AbortController();const f=fixture({metadata:async()=>new Promise(resolve=>{finish=resolve;})});
 const pending=f.search({cache:{read:async()=>undefined,write:async()=>{writes++;}}},ctrl.signal);await flush();ctrl.abort();finish({works:[doc()]});
 await assert.rejects(pending,{name:'AbortError'});assert.equal(writes,0);
});

test('an explicit deeper EPUB check searches later provider pages with a bounded request count',async()=>{
 const pages=[];const f=fixture({search:async opts=>{pages.push(opts.page);return {books:opts.page===2?[edition(opts.source)]:[],hasMore:true,total:50};}});
 const result=await f.checkSource(work(), 'gutenberg',undefined,{}, {pages:3});assert.equal(result.state,'available');assert.deepEqual(pages,[1,2,3]);
});

test('Most popular uses Open Library reading-log ranking and the selected language on every page',async()=>{
 const f=fixture();for(const page of [1,2]){
  await f.search({query:'Frankenstein',source:'all',sort:'most-popular',language:'en',page});
  const url=new URL(f.events.at(-1)[1]);assert.equal(url.pathname,'/search.json');assert.equal(url.searchParams.get('sort'),'readinglog');assert.equal(url.searchParams.get('language'),'eng');assert.equal(url.searchParams.get('page'),String(page));assert.match(url.searchParams.get('fields'),/language/);
 }
 const french=new URL(discoverySearchUrl('', 'Fiction',1,'most-popular','fr'));assert.equal(french.searchParams.get('language'),'fre');assert.equal(french.searchParams.get('sort'),'readinglog');
 const any=new URL(discoverySearchUrl('Book','',1,'most-popular','any'));assert.equal(any.searchParams.has('language'),false);
});
test('English trending retains the lightweight feed, excludes other/unknown languages and preserves real pagination',async()=>{
 const f=fixture({metadata:async url=>({works:Array.from({length:18},(_,i)=>doc(i+1,{language:i===0?['eng']:i===1?['fra']:[]}))})});
 const english=await f.search({language:'en'});assert.deepEqual(english.books.map(book=>book.id),['openlibrary-OL1W']);assert.equal(english.hasMore,true);assert.equal(english.total,null);assert.equal(new URL(f.events[0]?.[1]??discoveryLandingUrl(1)).pathname,'/trending/now.json');
 const french=await f.search({language:'fr',page:2});assert.deepEqual(french.books.map(book=>book.id),['openlibrary-OL2W']);
 const all=await f.search({language:'any'});assert.equal(all.books.length,18);
});
test('source browsing forwards language while mapping popularity to the provider-supported order',async()=>{
 const f=fixture();await f.search({source:'gutenberg',query:'Book',language:'fr',sort:'most-popular',page:2});
 const request=f.events.find(event=>event[0]==='search')[1];assert.equal(request.language,'fr');assert.equal(request.sort,'popular');assert.equal(request.page,2);
});


test('startup uses the plain phone-tested feed URL and switches once to daily after a timeout',async()=>{
 const requests=[];const f=fixture({metadata:async(url,signal,options)=>{requests.push({url,options});if(url.includes('/now.'))throw new CatalogError('timeout');return {works:[doc(2,{language:['eng']}),doc(3,{language:['fre']})]};}});
 const first=await f.search({language:'en'});assert.equal(requests[0].url,'https://openlibrary.org/trending/now.json?limit=18');
 assert.equal(requests[1].url,'https://openlibrary.org/trending/daily.json?limit=18');assert.ok(requests.every(r=>r.options.timeoutMs===10000&&r.options.attempts===1));
 assert.equal(first.trendingPeriod,'daily');assert.equal(first.noticeKind,'recovery');assert.match(first.notice,/daily trending/);assert.deepEqual(first.books.map(b=>b.id),['openlibrary-OL2W']);
 await f.search({page:2,language:'en',trendingPeriod:first.trendingPeriod});assert.match(requests[2].url,/trending\/daily.json/);assert.equal(new URL(requests[2].url).searchParams.get('page'),'2');
});
test('a malformed or unavailable recent feed can recover, but a rate limit or explicit search never launches extra feeds',async()=>{
 for(const failure of [new CatalogError('network'),new CatalogError('service',503),{works:[{}]}]){
  let calls=0;const f=fixture({metadata:async()=>{if(++calls===1){if(failure instanceof Error)throw failure;return failure;}return {works:[doc()]};}});
  assert.equal((await f.search({})).trendingPeriod,'daily');assert.equal(calls,2);
 }
 for(const opts of [{},{query:'Frankenstein'},{sort:'most-popular'},{trendingPeriod:'daily',page:2}]){
  let calls=0;const f=fixture({metadata:async()=>{calls++;throw new CatalogError(opts.query||opts.sort||opts.trendingPeriod?'timeout':'rate');}});
  await assert.rejects(f.search(opts),{kind:opts.query||opts.sort||opts.trendingPeriod?'timeout':'rate'});assert.equal(calls,1);
 }
});
test('failed feed recovery is bounded and cannot overwrite cache; cancelling cannot start or store a fallback',async()=>{
 let calls=0,writes=0;const f=fixture({metadata:async()=>{calls++;throw new CatalogError('timeout');}});
 await assert.rejects(f.search({cache:{read:async()=>undefined,write:async()=>{writes++;}}}),{kind:'timeout'});assert.equal(calls,2);assert.equal(writes,0);
 let reject;calls=0;const ctrl=new AbortController();const c=fixture({metadata:async()=>{calls++;return new Promise((_r,j)=>{reject=j;});}});
 const pending=c.search({},ctrl.signal);await flush();ctrl.abort();reject(new CatalogError('timeout'));await assert.rejects(pending,{name:'AbortError'});assert.equal(calls,1);
});
test('cached results avoid a second slow feed and retain the period needed for their next page',async()=>{
 let calls=0;const saved={page:{books:[work()],hasMore:true,total:null,collection:'trending',trendingPeriod:'daily'},savedAt:1};
 const f=fixture({metadata:async()=>{calls++;throw new CatalogError('timeout');}});const result=await f.search({cache:{read:async()=>saved}});
 assert.equal(calls,1);assert.equal(result.trendingPeriod,'daily');assert.equal(result.hasMore,true);assert.match(result.notice,/Showing saved/);
});
test('feed deadlines can be shortened without changing search deadlines or retrying a failed startup transport',async()=>{
 const calls=[];const request=createOpenLibraryRequest(async(...args)=>{calls.push(args);throw new CatalogError('network');});
 await assert.rejects(request('startup',undefined,{timeoutMs:10000,attempts:1}),{kind:'network'});assert.equal(calls.length,1);assert.equal(calls[0][4],10000);
});
test('search and subject are combined in the real API query with the requested language and ranking',()=>{
 const url=new URL(discoverySearchUrl('Harry Potter','science fiction',1,'most-popular','en'));
 assert.equal(url.searchParams.get('q'),'(harry potter) AND subject:"science fiction"');assert.equal(url.searchParams.get('language'),'eng');assert.equal(url.searchParams.get('sort'),'readinglog');
 assert.equal(new URL(discoverySearchUrl('','Poetry',1)).searchParams.get('q'),'subject:"poetry"');
});


test('an Open Library outage cannot delay source-only browsing, details or EPUB verification',async()=>{
 let now=1000,requests=0,healthy=false;const f=fixture({metadata:async()=>{requests++;if(!healthy)throw new CatalogError('timeout');return metadata([doc()]);}},()=>now);
 await assert.rejects(f.search({query:'Frankenstein'}),{kind:'timeout'});assert.equal(requests,1);
 const page=await f.search({source:'standard',query:'Frankenstein'});assert.equal(requests,1);assert.equal(page.books[0].id,'standard-1');assert.equal(page.books[0].coverUrl,'');assert.match(page.notice,/Browsing this source directly/);
 assert.equal((await f.details(page.books[0])).title,'Frankenstein');assert.equal((await f.checkSource(page.books[0],'standard')).state,'available');assert.equal(requests,1);
 await f.search({source:'standard',page:2});assert.equal(requests,1);
 now+=60001;healthy=true;const recovered=await f.search({source:'standard'});assert.equal(requests,2);assert.equal(recovered.books[0].id,'openlibrary-OL1W');assert.match(recovered.books[0].coverUrl,/covers.openlibrary/);
});
test('optional source cover matching has a shorter deadline and one attempt; cancellation does not start an outage cooldown',async()=>{
 let options,release;const ctrl=new AbortController();let calls=0;
 const f=fixture({metadata:async(_url,_signal,opts)=>{calls++;options=opts;if(calls===1)return new Promise(resolve=>{release=resolve;});return metadata([doc()]);}});
 const pending=f.search({source:'standard'},ctrl.signal);await flush();assert.deepEqual(options,{timeoutMs:6000,attempts:1});ctrl.abort();release(metadata([doc()]));await assert.rejects(pending,{name:'AbortError'});
 await f.search({source:'standard'});assert.equal(calls,2);
});


test('one missing work is not treated as an Open Library outage for unrelated source covers',async()=>{
 let calls=0;const f=fixture({metadata:async url=>{calls++;if(new URL(url).pathname.startsWith('/works/'))throw new CatalogError('unavailable',404);return metadata([doc()]);}});
 await assert.rejects(f.details(work()),{kind:'unavailable'});const page=await f.search({source:'standard'});assert.equal(calls,2);assert.match(page.books[0].coverUrl,/covers.openlibrary/);
});

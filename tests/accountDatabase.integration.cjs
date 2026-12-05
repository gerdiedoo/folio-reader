const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync, execFile } = require('node:child_process');
const { test } = require('node:test');
const root = path.resolve(__dirname, '..');
const A = '00000000-0000-4000-8000-000000000001';
const B = '00000000-0000-4000-8000-000000000002';
const tables = ['books', 'highlights', 'lexicon', 'reading_goals', 'reading_settings'];
const migration = fs.readFileSync(path.join(root, 'supabase/migrations/202611200001_account_isolation.sql'), 'utf8');

test('PostgreSQL account isolation, migration and legacy preservation', { timeout: 180000 }, async t => {
  const container = `folio-account-test-${process.pid}-${Date.now()}`;
  const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
  const sql = input => process.env.FOLIO_TEST_SQL_DRIVER ? execFileSync(process.execPath, [process.env.FOLIO_TEST_SQL_DRIVER], { input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }) : execFileSync('docker', ['exec', '-i', container, 'psql', '-X', '-q', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1'], { input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
  const role = (id, body) => `set role authenticated; select set_config('request.jwt.claim.sub', '${id}', false);\n${body}\nreset role;`;
  const denied = statement => `do $test$ begin begin ${statement}; raise exception 'Expected permission denial'; exception when insufficient_privilege then null; end; end $test$;`;
  const check = (expression, label) => `do $test$ begin if not (${expression}) then raise exception '${label}'; end if; end $test$;`;
  let created = false;
  try {
    if (!process.env.FOLIO_TEST_SQL_DRIVER) {
    docker('run', '--name', container, '--network', 'none', '-e', 'POSTGRES_PASSWORD=local-test-only', '-d', 'postgres:17-alpine');
    created = true;
    let ready = false;
    for (let attempt = 0; attempt < 150; attempt++) {
      try {
        // pg_isready can succeed against the image's temporary init server.
        // Wait until init finishes, then require the final server to be ready.
        const logs = docker('logs', container);
        if (!logs.includes('PostgreSQL init process complete; ready for start up.')) throw new Error('Still initializing');
        docker('exec', container, 'pg_isready', '-U', 'postgres'); ready = true; break;
      }
      catch { await new Promise(resolve => setTimeout(resolve, 200)); }
    }
    assert.ok(ready, `PostgreSQL must be ready after initialization. ${ready ? '' : docker('logs', container).slice(-3000)}`);
    }
    sql(`do $$ begin if not exists(select from pg_roles where rolname='anon') then create role anon nologin; end if; if not exists(select from pg_roles where rolname='authenticated') then create role authenticated nologin; end if; end $$;
      create schema auth; create table auth.users (id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      grant usage on schema auth to anon, authenticated;
      insert into auth.users values ('${A}'), ('${B}');`);
    sql(fs.readFileSync(path.join(root, 'tests/fixtures/legacy-shared-schema.sql'), 'utf8'));
    sql(`insert into public.books(id,title,author) values ('legacy','Legacy book','Test author');
      insert into public.highlights(id,book_id,book_title,text) values ('legacy','legacy','Legacy book','Keep this note');
      insert into public.lexicon(id,word,definition) values ('legacy','keep','Preserved');
      insert into public.reading_goals(id) values ('legacy');
      insert into public.reading_settings(id) values ('legacy');`);
    await t.test('canonical schema matches the migration and applies twice without deleting shared records', () => {
      assert.equal(fs.readFileSync(path.join(root, 'supabase/schema.sql'), 'utf8'), migration);
      const missingSetup = sql(fs.readFileSync(path.join(root,'docs/main-backend-check.sql'),'utf8'));
      assert.match(missingSetup,/CHECK SETUP/);
      sql(migration); sql(migration);
      for (const table of tables) sql(check(`(select count(*) = 1 from public.${table})`, `Lost legacy ${table}`));
    });
    await t.test('two accounts can store the same local IDs independently in every private table', () => {
      for (const id of [A, B]) sql(role(id, `
        insert into public.folio_books(id,title,author) values ('same','Private book','Test author');
        insert into public.folio_highlights(id,book_id,book_title,text) values ('same','same','Private book','Private note');
        insert into public.folio_lexicon(id,word,definition) values ('same','word','Private definition');
        insert into public.folio_reading_goals(id) values ('same');
        insert into public.folio_reading_settings(id) values ('same');
        insert into public.library_backups(user_id,books) values ('${id}','[]');`));
      for (const id of [A, B]) for (const table of tables) sql(role(id, check(`(select count(*) = 1 and bool_and(user_id = '${id}') from public.folio_${table})`, `Cross-account read ${table}`)));
    });
    await t.test('forged ownership, cross-account updates and deletion are blocked', () => {
      for (const table of tables) {
        const values = table === 'books' ? "id,title,author) values ('forged','x','x'" : table === 'highlights' ? "id,book_id,book_title,text) values ('forged','x','x','x'" : table === 'lexicon' ? "id,word,definition) values ('forged','x','x'" : "id) values ('forged'";
        const [columns, tuple] = values.split(') values (');
        sql(role(B, denied(`insert into public.folio_${table}(user_id,${columns}) values ('${A}',${tuple})`)));
        sql(role(B, denied(`update public.folio_${table} set user_id = '${A}' where id = 'same'`)));
        sql(role(B, `update public.folio_${table} set id='changed' where user_id='${A}'; delete from public.folio_${table} where user_id='${A}';`));
        sql(check(`(select count(*) = 1 from public.folio_${table} where user_id='${A}' and id='same')`, `Other account altered ${table}`));
      }
      sql(role(B, denied(`insert into public.library_backups(user_id,books) values ('${A}','[]') on conflict(user_id) do update set books=excluded.books`)));
      sql(role(B, check(`(select count(*)=1 and bool_and(user_id='${B}') from public.library_backups)`, 'Backup visibility leaked')));
    });
    await t.test('account backup upsert returns its owner and restores the exact JSON without crossing accounts', () => {
      const books = [{ title: 'Backup edition', author: 'Test author', gutenbergId: 1342, currentPage: 3, progressPercent: 32 }];
      const encoded = JSON.stringify(books);
      sql(role(A, `insert into public.library_backups(user_id,books) values ('${A}','${encoded}') on conflict(user_id) do update set books=excluded.books returning user_id;`));
      sql(role(A, check(`(select books='${encoded}'::jsonb from public.library_backups where user_id='${A}')`, 'Backup did not round-trip')));
      sql(role(B, check(`(select books='[]'::jsonb from public.library_backups where user_id='${B}')`, 'Other account backup was altered')));
    });
    await t.test('anonymous clients and authenticated clients cannot read quarantined shared tables', () => {
      for (const table of [...tables, ...tables.map(name => 'folio_' + name), 'library_backups']) sql(`set role anon; ${denied(`select * from public.${table}`)} reset role;`);
      for (const table of tables) sql(role(A, denied(`select * from public.${table}`)));
    });
    await t.test('anonymous writes and authenticated TRUNCATE cannot bypass row ownership', () => {
      sql(`set role anon; ${denied("insert into public.folio_books(user_id,id,title,author) values ('"+A+"','forged','x','x')")} reset role;`);
      sql(role(B, denied('truncate public.folio_books')));
    });
    await t.test('a broad additional permissive policy cannot bypass the owner boundary', () => {
      sql('create policy test_open on public.folio_books for all to authenticated using(true) with check(true);');
      sql(role(B, check(`(select count(*)=1 and bool_and(user_id='${B}') from public.folio_books)`, 'Permissive policy bypassed boundary')));
      sql(role(B, denied(`insert into public.folio_books(user_id,id,title,author) values ('${A}','forged','x','x')`)));
    });
    await t.test('migration reruns preserve private data and owners can delete only their rows', () => {
      sql(migration);
      for (const table of tables) sql(check(`(select count(*)=2 from public.folio_${table})`, `Private rows lost ${table}`));
      sql(role(A, "delete from public.folio_books where id='same';"));
      sql(check(`(select count(*)=1 and bool_and(user_id='${B}') from public.folio_books)`, 'Owner deletion crossed accounts'));
    });
    await t.test('deleting an auth account cascades only its private data', () => {
      sql(`delete from auth.users where id='${A}';`);
      for (const table of tables) sql(check(`(select count(*)=1 and bool_and(user_id='${B}') from public.folio_${table})`, `Account deletion crossed ${table}`));
      for (const table of tables) sql(check(`(select count(*)=1 from public.${table})`, `Legacy record removed ${table}`));
    });
    await t.test('revision protocol enforces ownership, compare-and-swap, retry identity and persistent deletion', () => {
      sql(`insert into auth.users values ('${A}');`);
      const revisionMigration = fs.readFileSync(path.join(root,'supabase/migrations/202611210001_revision_sync.sql'),'utf8');
      sql(revisionMigration); sql(revisionMigration);
      const write = (owner, kind, id, payload, revision, token) => `public.folio_write_record('${owner}','${kind}','${id}',${payload === null ? 'null' : "'"+JSON.stringify(payload).replaceAll("'","''")+"'::jsonb"},${revision},'00000000-1111-4000-8000-${String(token).padStart(12,'0')}')`;
      const book={id:'reader-book',title:'Test edition',author:'Author',coverUrl:'',progressPercent:0,currentPage:1,totalPages:2};
      const first=write(A,'book',book.id,book,0,1);
      sql(role(A,check(`(${first}->>'accepted')::boolean`,'Initial revision rejected')));
      sql(role(A,check(`(${first}->'record'->>'revision')::int=1`,'Retry duplicated revision')));
      sql(role(A,check(`not (${write(A,'book',book.id,{...book,title:'Stale'},0,2)}->>'accepted')::boolean`,'Stale revision overwrote')));
      sql(role(A,denied(`select ${write(B,'book','forged', {...book,id:'forged'},0,3)}`)));
      sql(role(B,check(`(select count(*)=0 from public.folio_records where id='reader-book')`,'Revision visibility crossed accounts')));
      sql(role(B,denied(`update public.folio_records set payload=null where id='reader-book'`)));
      sql(`set role anon; ${denied(`select ${first}`)} reset role;`);
      const note={id:'note',bookId:book.id,bookTitle:book.title,text:'Original note',chapter:'Start',page:1,colorName:'Amber Crayon',colorHex:'#F8E8A2',dateAdded:''};
      sql(role(A,check(`(${write(A,'highlight','note',note,0,4)}->>'accepted')::boolean`,'Note rejected')));
      sql(role(A,check(`(${write(A,'book',book.id,null,1,5)}->>'accepted')::boolean`,'Removal rejected')));
      sql(role(A,check(`(select payload is null and revision=2 from public.folio_records where kind='highlight' and id='note')`,'Child removal not retained')));
      sql(role(A,check(`not (${write(A,'highlight','offline-note',{...note,id:'offline-note'},0,6)}->>'accepted')::boolean`,'Stale child recreated')));
      sql(role(A,check(`not (${write(A,'book',book.id,book,1,7)}->>'accepted')::boolean`,'Stale book resurrected')));
      sql(revisionMigration);
      sql(role(A,check(`(select payload is null from public.folio_records where kind='book' and id='reader-book')`,'Migration resurrected removal')));
      sql(role(A,check(`(select count(*)=count(distinct change_id) from public.folio_records)`,'Change cursor duplicated')));
      sql(role(A,denied(`insert into public.folio_books(id,title,author) values ('bypass','x','x')`)));
    });
    await t.test('simultaneous writes to a new record accept exactly one base revision',async()=>{
      const run = input => new Promise((resolve,reject)=>{ const child=execFile(process.env.FOLIO_TEST_SQL_DRIVER ? process.execPath : 'docker',process.env.FOLIO_TEST_SQL_DRIVER ? [process.env.FOLIO_TEST_SQL_DRIVER] : ['exec','-i',container,'psql','-X','-q','-U','postgres','-v','ON_ERROR_STOP=1'],{encoding:'utf8'},(error,stdout)=>error?reject(error):resolve(stdout));child.stdin.end(input); });
      const outputs=await Promise.all([1,2].map(token=>run(`begin; ${role(A,`select public.folio_write_record('${A}','book','race','{"id":"race","title":"Concurrent","author":"Test"}',0,'11111111-1111-4111-8111-00000000000${token}'); select pg_sleep(0.2);`)} commit;`)));
      assert.equal(outputs.filter(value=>/"accepted"\s*:\s*true/.test(value)).length,1);
      assert.equal(outputs.filter(value=>/"accepted"\s*:\s*false/.test(value)).length,1);
      sql(check("(select revision=1 from public.folio_records where kind='book' and id='race')",'Competing writes advanced the same base twice'));
    });
    await t.test('read-only deployment audit reports installed isolation and revision objects without exposing records',()=>{
      const report=sql(fs.readFileSync(path.join(root,'docs/main-backend-check.sql'),'utf8'));
      assert.match(report,/PASS/);assert.doesNotMatch(report,/CHECK SETUP/);
    });
    await t.test('community publishing, readlist visibility and list moderation across two accounts', () => {
      const migration = fs.readFileSync(path.join(root, 'supabase/migrations/202612040001_community.sql'), 'utf8');
      sql(migration);
      const passages = fs.readFileSync(path.join(root, 'supabase/migrations/202612040003_list_passages.sql'), 'utf8');
      sql(passages);
      const list = '12345678-0000-4000-8000-000000000001';
      const key = "'openlibrary-OL123W','Example','Author'";
      sql(role(A, `
        insert into reader_readlist(book_key,title,author) values (${key});
        insert into reader_profiles(handle) values ('first_reader');
        insert into reader_reviews(book_key,title,author,rating) values (${key},4);
        insert into reader_reviews(book_key,title,author,rating,body) values (${key},5,'Read it twice')
          on conflict(user_id,book_key) do update set rating=excluded.rating, body=excluded.body;
        insert into reader_lists(id,name) values ('${list}','Short novels');
        insert into reader_list_books(list_id,book_key,title,author) values ('${list}',${key}) on conflict do nothing;
      `));
      sql(role(A, `
        insert into reader_list_passages(list_id,entry_id,kind,book_title,body) values
          ('${list}','one','highlight','Example','A passage'), ('${list}','one','note','Example','My reflection');
        insert into reader_list_passages(list_id,entry_id,kind,book_title,body) values
          ('${list}','one','note','Example','Updated reflection') on conflict(list_id,entry_id,kind) do update set body=excluded.body;
      `));
      sql(passages);
      sql(migration); // Existing records survive an operator retry.
      sql(role(B, `
        insert into reader_profiles(handle) values ('second_reader');
        ${check('(select count(*)=0 from reader_readlist)', 'Private readlist was visible')}
        ${check("(select count(*)=1 from reader_reviews where rating=5 and body='Read it twice')", 'Review unavailable')}
        ${check("(select count(*)=1 from reader_lists join reader_profiles using(user_id) where handle='first_reader')", 'Profile list unavailable')}
        ${check('(select count(*)=1 from reader_list_books)', 'List books unavailable')}
        ${check("(select count(*)=1 from reader_list_passages where body='Updated reflection')", 'Published note unavailable')}
        ${denied(`insert into reader_list_passages values ('${list}','other','note','Example','Unauthorized')`)}
        update reader_list_passages set body='Unauthorized';
        delete from reader_list_passages;
        insert into reader_comments(list_id,body) values ('${list}','Good choice.');
        ${denied(`insert into reader_list_books(list_id,book_key,title,author) values ('${list}','forged','x','x')`)}
        ${denied(`insert into reader_comments(user_id,list_id,body) values ('${A}','${list}','forged')`)}
        update reader_reviews set rating=1 where user_id='${A}';
        delete from reader_lists where id='${list}'; delete from reader_list_books;
        update reader_profiles set share_readlist=true where user_id='${A}';
        ${check('(select count(*)=0 from reader_readlist)', 'Another user shared a readlist')}
      `));
      sql(role(A, `
        ${check('(select count(*)=1 from reader_comments)', 'Comment unavailable')}
        ${check('(select count(*)=1 from reader_list_books)', 'Another user removed a book')}
        ${check('(select count(*)=1 from reader_reviews where rating=5)', 'Another user edited a review')}
        ${check("(select count(*)=2 from reader_list_passages where body <> 'Unauthorized')", 'Another reader modified a list passage')}
        delete from reader_list_passages where list_id='${list}' and kind='note';
        ${check("(select count(*)=1 from reader_list_passages where kind='highlight')", 'Removing a note affected its highlight')}
        update reader_profiles set share_readlist=true;
        delete from reader_comments where list_id='${list}';
      `));
      sql(role(B, check('(select count(*)=1 from reader_readlist)', 'Shared readlist unavailable')));
      sql(role(A, `update reader_profiles set share_readlist=false; delete from reader_lists where id='${list}';`));
      sql(role(B, check('(select count(*)=0 from reader_readlist)', 'Readlist remained public') +
        check('(select count(*)=0 from reader_list_books)', 'Orphaned list book') +
        check('(select count(*)=0 from reader_list_passages)', 'Orphaned shared passage') +
        check('(select count(*)=0 from reader_comments)', 'Comment removal failed')));
      sql('set role anon; ' + denied('select * from reader_profiles') + ' reset role;');
    });
    await t.test('comments can receive nested replies only in their own list and survive parent removal', () => {
      const migration = fs.readFileSync(path.join(root, 'supabase/migrations/202612050001_threaded_comments.sql'), 'utf8');
      const list = '12345678-0000-4000-8000-000000000011';
      const other = '12345678-0000-4000-8000-000000000012';
      const parent = '12345678-0000-4000-8000-000000000013';
      const child = '12345678-0000-4000-8000-000000000014';
      sql(role(A, `insert into reader_lists(id,name) values ('${list}','Discussion'),('${other}','Other');
        insert into reader_comments(id,list_id,body) values ('${parent}','${list}','Original');`));
      sql(migration); sql(migration);
      sql(role(B, `insert into reader_comments(id,list_id,parent_id,body) values ('${child}','${list}','${parent}','Reply');
        do $$ begin
          insert into reader_comments(list_id,parent_id,body) values ('${other}','${parent}','Wrong list');
          raise exception 'Cross-list parent accepted';
        exception when foreign_key_violation then null; end $$;
        delete from reader_comments where id='${parent}';`));
      sql(role(A, `insert into reader_comments(list_id,parent_id,body) values ('${list}','${child}','Nested');
        ${check("(select count(*)=2 from reader_comment_threads where reply_count=1)", 'Incorrect nested counts')}
        delete from reader_comments where id='${parent}';
        ${check("(select count(*)=1 from reader_comment_threads where parent_id is null and body='Reply' and reply_count=1)", 'Reply lost after removal')}
        delete from reader_lists where id in ('${list}','${other}');
        ${check('(select count(*)=0 from reader_comment_threads)', 'Orphaned conversation')}`));
      sql('set role anon;' + denied('select * from reader_comment_threads') + 'reset role;');
    });
    await t.test('reader profiles show chosen books and connections and restrict changes to their owner', () => {
      const migration = fs.readFileSync(path.join(root, 'supabase/migrations/202612040004_reader_profiles.sql'), 'utf8');
      sql(migration);
      sql(role(A, `
        insert into reader_follows values ('${A}','${B}') on conflict do nothing;
        insert into reader_liked_books(user_id,book_key,title,author) values ('${A}','one','First book','Writer');
        insert into reader_current_books values ('${A}','one','First book','Writer');
        insert into reader_current_books values ('${A}','two','Second book','Writer')
          on conflict(user_id) do update set title=excluded.title, book_key=excluded.book_key;
      `));
      sql(migration);
      sql(role(B, `
        ${check("(select count(*)=1 from reader_follows join reader_profiles on user_id=follower_id where handle='first_reader' and following_id='"+B+"')", 'Follower missing')}
        ${check("(select count(*)=1 from reader_liked_books where title='First book')", 'Like missing')}
        ${check("(select count(*)=1 from reader_current_books where title='Second book')", 'Reading status missing')}
        ${denied("insert into reader_liked_books(user_id,book_key,title,author) values ('"+A+"','extra','Extra','')")}
        ${denied("insert into reader_follows values ('"+A+"','"+B+"') on conflict do nothing")}
        delete from reader_follows; delete from reader_current_books; delete from reader_liked_books;
      `));
      sql(role(A, `
        ${check("(select count(*)=1 from reader_follows) and (select count(*)=1 from reader_current_books) and (select count(*)=1 from reader_liked_books)", 'Another reader cleared profile activity')}
        delete from reader_follows; delete from reader_liked_books; delete from reader_current_books;
      `));
      sql(role(B, check("(select count(*)=0 from reader_follows) and (select count(*)=0 from reader_current_books) and (select count(*)=0 from reader_liked_books)", 'Cleared activity still visible')));
      sql('set role anon;' + denied('select * from reader_follows') + denied('select * from reader_liked_books') + denied('select * from reader_current_books') + 'reset role;');
    });
    await t.test('list visibility covers books, passages and comment threads, and profile edits are owner-only', () => {
      const migration = fs.readFileSync(path.join(root, 'supabase/migrations/202612050002_profile_editable_lists.sql'), 'utf8');
      const list = '12345678-0000-4000-8000-000000000021';
      const books = '[{"book_key":"one","title":"Example","author":"Writer"}]';
      sql(migration); sql(migration);
      sql(role(A, `select save_reader_list('${list}', 'Private', false, '${books}', true);
        select save_reader_list('${list}', 'Private retry', false, '${books}', true);
        insert into reader_list_passages(list_id,entry_id,kind,book_title,body)
          values ('${list}','one','note','Example','Private note');
        insert into reader_comments(list_id,body) values ('${list}','Private comment');
        update reader_profiles set handle='renamed_reader', avatar='data:image/jpeg;base64,AA==' where user_id='${A}';
        ${check(`(select count(*)=1 from reader_list_books where list_id='${list}')`, 'Retry duplicated list books')}`));
      sql(role(B, `
        ${['reader_lists', 'reader_list_books', 'reader_list_passages', 'reader_comments', 'reader_comment_threads'].map(table =>
          check(`(select count(*)=0 from ${table} where ${table === 'reader_lists' ? 'id' : 'list_id'}='${list}')`, 'Private list leaked through ' + table)).join('')}
        ${denied(`insert into reader_comments(list_id,body) values ('${list}','Unauthorized')`)}
        ${denied(`select save_reader_list('${list}','Unauthorized',true,'[]',false)`)}
        update reader_profiles set handle='different_reader', avatar=null where user_id='${A}';
        ${check(`(select count(*)=1 from reader_profiles where user_id='${A}' and handle='renamed_reader' and avatar is not null)`, 'Non-owner edited profile')}`));
      sql(role(A, `select save_reader_list('${list}', 'Public', true, '[]', false);`));
      sql(role(B, check(`(select count(*)=1 from reader_comment_threads where list_id='${list}')`, 'Published thread unavailable')));
      sql(role(A, `delete from reader_lists where id='${list}'; update reader_profiles set handle='first_reader', avatar=null where user_id='${A}';`));
    });
    await t.test('the sample reader can be seeded twice and found by signed-in readers', () => {
      sql(`alter table auth.users add raw_app_meta_data jsonb, add banned_until timestamptz,
        add created_at timestamptz, add updated_at timestamptz;`);
      const fixture = fs.readFileSync(path.join(root, 'supabase/fixtures/folio-sample-reader.sql'), 'utf8');
      sql(fixture); sql(fixture);
      sql(role(A, check("(select count(*)=1 from reader_profiles where handle='folio_sample')", 'Sample profile unavailable')
        + check("(select count(*)=2 from reader_list_books where list_id='30e5ce8e-ae7b-4e08-9441-c138872557ed')", 'Sample list books unavailable')));
    });
    await t.test('guests can read published ratings and review text without account access', () => {
      const guest = fs.readFileSync(path.join(root, 'supabase/migrations/202612040002_guest_reviews.sql'), 'utf8');
      sql(guest); sql(guest);
      sql(role(B, `
        insert into reader_reviews(book_key,title,author,rating) values ('star-only','Stars','Author',4);
        insert into reader_reviews(book_key,title,author,body) values ('text-only','Words','Author','A good read.');
      `));
      sql(`set role anon;
        ${check("(select count(*)=1 from reader_public_reviews where book_key='star-only' and handle='second_reader' and rating=4 and body='')", 'Guest rating missing')}
        ${check("(select count(*)=1 from reader_public_reviews where book_key='text-only' and rating is null and body='A good read.')", 'Guest review missing')}
        ${check("(select count(*)=1 from reader_public_reviews where book_key='openlibrary-OL123W' and rating=5 and handle='first_reader')", 'Pre-existing review missing')}
        ${check("(select array_agg(column_name::text order by ordinal_position) = array['book_key','title','author','handle','rating','body','created_at'] from information_schema.columns where table_schema='public' and table_name='reader_public_reviews')", 'Unexpected public fields')}
        ${['reader_profiles','reader_reviews','reader_lists','reader_list_books','reader_comments','reader_readlist','reader_list_passages'].map(t => denied('select * from ' + t)).join('')}
        ${denied("insert into reader_reviews(user_id,book_key,title,author,rating) values ('"+A+"','fake','Fake','Author',5)")}
        ${check("not has_table_privilege(current_user,'reader_public_reviews','INSERT') and not has_table_privilege(current_user,'reader_public_reviews','UPDATE') and not has_table_privilege(current_user,'reader_public_reviews','DELETE')", 'Guest write access')}
        reset role;`);
      sql(role(B, "delete from reader_reviews where book_key='text-only';"));
      sql("set role anon;" + check("(select count(*)=0 from reader_public_reviews where book_key='text-only')", 'Removed review still published') + "reset role;");
    });
  } finally {
    try { if (created) docker('rm', '-f', container); } catch { /* Nothing created or already removed. */ }
  }
});

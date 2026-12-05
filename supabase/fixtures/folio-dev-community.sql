-- Run in the Folio Dev SQL Editor (project ntdhzgjkmfohgjzymdgh).
-- Manual fixture, after the Community migration. Safe to run again.
begin;

do $seed$
declare
  fern constant uuid := '270df079-0a60-4d33-b881-a1789d01f025';
  wren constant uuid := '53905d80-6448-4f81-86da-889f7d004962';
  shelf constant uuid := '875996ba-1e34-400c-9044-cebf3a96dc7d';
  reply constant uuid := '1558d066-a686-4d6a-8d33-b5a385de9310';
  frankenstein constant text := 'openlibrary-OL450063W';
  pride constant text := 'openlibrary-OL66554W';
  marker constant jsonb := '{"folio_dev_fixture":"community_v1"}';
begin
  -- These auth rows anchor foreign keys. They have no sign-in identities,
  -- email addresses or passwords. Only reuse IDs belonging to this fixture.
  insert into auth.users (id, raw_app_meta_data, banned_until, created_at, updated_at)
    values (fern, marker, '9999-01-01 UTC', now(), now()),
           (wren, marker, '9999-01-01 UTC', now(), now())
    on conflict (id) do nothing;
  if (select count(*) from auth.users where id in (fern,wren) and raw_app_meta_data @> marker) <> 2 then
    raise exception 'A sample reader ID already belongs to another account.';
  end if;

  insert into public.reader_profiles (user_id, handle, share_readlist)
    values (fern, 'demo_fern', true), (wren, 'demo_wren', false)
    on conflict (user_id) do nothing;

  insert into public.reader_reviews (user_id, book_key, title, author, rating, body)
    values (fern, frankenstein, 'Frankenstein', 'Mary Shelley', 5,
            'The creature learning to speak moved me more than the laboratory scene.'),
           (wren, frankenstein, 'Frankenstein', 'Mary Shelley', 4, ''),
           (wren, pride, 'Pride and Prejudice', 'Jane Austen', null,
            'On a second read I noticed how often Elizabeth changes her mind after a conversation.')
    on conflict (user_id, book_key) do nothing;

  insert into public.reader_readlist (user_id, book_key, title, author)
    values (fern, pride, 'Pride and Prejudice', 'Jane Austen')
    on conflict (user_id, book_key) do nothing;
  insert into public.reader_lists (id, user_id, name)
    values (shelf, fern, 'Demo · Classics worth rereading') on conflict (id) do nothing;
  if not exists (select from public.reader_lists where id = shelf and user_id = fern) then
    raise exception 'The sample list ID already belongs to another reader.';
  end if;
  insert into public.reader_list_books (list_id, book_key, title, author)
    values (shelf, frankenstein, 'Frankenstein', 'Mary Shelley'),
           (shelf, pride, 'Pride and Prejudice', 'Jane Austen')
    on conflict (list_id, book_key) do nothing;
  insert into public.reader_comments (id, list_id, user_id, body)
    values (reply, shelf, wren, 'I like this pairing. Both books let the reader see what the narrator misses.')
    on conflict (id) do nothing;
end
$seed$;

commit;

select p.handle, r.title, r.rating, r.body
from public.reader_profiles p join public.reader_reviews r using (user_id)
where p.user_id in ('270df079-0a60-4d33-b881-a1789d01f025', '53905d80-6448-4f81-86da-889f7d004962')
order by r.title, p.handle;

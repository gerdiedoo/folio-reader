-- Run in the Folio project's SQL Editor after applying the Community migrations.
begin;
do $seed$
declare
  sample constant uuid := 'eb90dab2-b063-4dac-ad25-245fd79d1630';
  shelf constant uuid := '30e5ce8e-ae7b-4e08-9441-c138872557ed';
  marker constant jsonb := '{"folio_fixture":"sample_reader"}';
begin
  -- This demo reader has no email, password or sign-in identity.
  insert into auth.users(id, raw_app_meta_data, banned_until, created_at, updated_at)
  values (sample, marker, '9999-01-01 UTC', now(), now())
  on conflict (id) do nothing;
  if not exists (select from auth.users where id = sample and raw_app_meta_data @> marker) then
    raise exception 'Sample reader ID already belongs to another account.';
  end if;

  insert into public.reader_profiles(user_id, handle, share_readlist)
  values (sample, 'folio_sample', true) on conflict (user_id) do nothing;

  insert into public.reader_lists(id, user_id, name, is_public)
  values (shelf, sample, 'Demo · Stories to revisit', true) on conflict (id) do nothing;
  if not exists (select from public.reader_lists where id = shelf and user_id = sample) then
    raise exception 'Sample list ID already belongs to another reader.';
  end if;

  insert into public.reader_list_books(list_id, book_key, title, author)
  values (shelf, 'openlibrary-OL450063W', 'Frankenstein', 'Mary Shelley'),
         (shelf, 'openlibrary-OL66554W', 'Pride and Prejudice', 'Jane Austen')
  on conflict do nothing;

  insert into public.reader_current_books(user_id, book_key, title, author)
  values (sample, 'openlibrary-OL450063W', 'Frankenstein', 'Mary Shelley') on conflict do nothing;
end
$seed$;
commit;

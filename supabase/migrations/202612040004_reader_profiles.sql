begin;
create table if not exists public.reader_follows (
  follower_id uuid not null references public.reader_profiles(user_id) on delete cascade,
  following_id uuid not null references public.reader_profiles(user_id) on delete cascade,
  primary key(follower_id, following_id),
  check(follower_id <> following_id)
);
create index if not exists reader_follows_following on public.reader_follows(following_id, follower_id);
create table if not exists public.reader_liked_books (
  user_id uuid not null references public.reader_profiles(user_id) on delete cascade,
  book_key text not null check(length(book_key) between 1 and 480),
  title text not null check(length(trim(title)) between 1 and 500),
  author text not null check(length(author) <= 500),
  created_at timestamptz not null default now(),
  primary key(user_id, book_key)
);
create table if not exists public.reader_current_books (
  user_id uuid primary key references public.reader_profiles(user_id) on delete cascade,
  book_key text not null check(length(book_key) between 1 and 480),
  title text not null check(length(trim(title)) between 1 and 500),
  author text not null check(length(author) <= 500)
);
do $migration$
declare relation text; owner_column text;
begin
  foreach relation in array array['reader_follows','reader_liked_books','reader_current_books'] loop
    owner_column := case when relation = 'reader_follows' then 'follower_id' else 'user_id' end;
    execute format('alter table public.%I enable row level security', relation);
    execute format('revoke all on public.%I from public, anon, authenticated', relation);
    execute format('grant select, insert, delete on public.%I to authenticated', relation);
    execute format('drop policy if exists profile_read on public.%I',relation);
    execute format('create policy profile_read on public.%I for select to authenticated using (true)',relation);
    execute format('drop policy if exists owner_write on public.%I',relation);
    execute format('create policy owner_write on public.%I for all to authenticated using (%I = (select auth.uid())) with check (%I = (select auth.uid()))',relation,owner_column,owner_column);
  end loop;
end
$migration$;
grant update(user_id,book_key,title,author) on public.reader_current_books to authenticated;
commit;

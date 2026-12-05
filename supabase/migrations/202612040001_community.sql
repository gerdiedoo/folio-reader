-- Opt-in reader profiles. Community content is visible to signed-in readers.
begin;

create table if not exists public.reader_profiles (
  user_id uuid primary key default auth.uid() references auth.users on delete cascade,
  handle text not null unique check (handle ~ '^[a-z0-9_]{3,24}$'),
  share_readlist boolean not null default false
);
create table if not exists public.reader_readlist (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  book_key text not null check (length(book_key) between 1 and 480),
  title text not null check (length(trim(title)) between 1 and 500),
  author text not null check (length(author) <= 500),
  created_at timestamptz not null default now(),
  primary key(user_id, book_key)
);
create table if not exists public.reader_reviews (
  user_id uuid not null default auth.uid() references public.reader_profiles on delete cascade,
  book_key text not null check (length(book_key) between 1 and 480),
  title text not null check (length(trim(title)) between 1 and 500),
  author text not null check (length(author) <= 500),
  rating smallint check (rating between 1 and 5),
  body text not null default '' check (length(body) <= 4000),
  created_at timestamptz not null default now(),
  check (rating is not null or length(trim(body)) > 0),
  primary key(user_id, book_key)
);
create table if not exists public.reader_lists (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.reader_profiles on delete cascade,
  name text not null check (length(trim(name)) between 1 and 100),
  created_at timestamptz not null default now()
);
create table if not exists public.reader_list_books (
  list_id uuid not null references public.reader_lists on delete cascade,
  book_key text not null check (length(book_key) between 1 and 480),
  title text not null check (length(trim(title)) between 1 and 500),
  author text not null check (length(author) <= 500),
  created_at timestamptz not null default now(),
  primary key(list_id, book_key)
);
create table if not exists public.reader_comments (
  id uuid primary key default gen_random_uuid(),
  list_id uuid not null references public.reader_lists on delete cascade,
  user_id uuid not null default auth.uid() references public.reader_profiles on delete cascade,
  body text not null check (length(trim(body)) between 1 and 1500),
  created_at timestamptz not null default now()
);
create index if not exists reader_reviews_book on public.reader_reviews(book_key, created_at desc);
create index if not exists reader_lists_owner on public.reader_lists(user_id, created_at desc);
create index if not exists reader_comments_list on public.reader_comments(list_id, created_at);

do $migration$
declare
  relation text;
begin
  foreach relation in array array['reader_profiles','reader_readlist','reader_reviews','reader_lists','reader_list_books','reader_comments'] loop
    execute format('alter table public.%I enable row level security', relation);
    execute format('revoke all on public.%I from public, anon, authenticated', relation);
    execute format('grant select, insert, delete on public.%I to authenticated', relation);
    execute format('drop policy if exists community_read on public.%I', relation);
    if relation <> 'reader_readlist' then
      execute format('create policy community_read on public.%I for select to authenticated using (true)', relation);
    end if;
    execute format('drop policy if exists owner_write on public.%I', relation);
    if relation <> 'reader_list_books' then
      execute format('create policy owner_write on public.%I for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', relation);
    end if;
  end loop;
end
$migration$;

grant update(handle, share_readlist) on public.reader_profiles to authenticated;
grant update(rating, body, title, author, user_id, book_key) on public.reader_reviews to authenticated;
-- An upsert may touch the conflict columns. RLS checks ownership before and after.
create policy community_read on public.reader_readlist for select to authenticated using (
  exists (select 1 from public.reader_profiles p where p.user_id = reader_readlist.user_id and p.share_readlist)
);
create policy owner_write on public.reader_list_books for all to authenticated using (
  exists (select 1 from public.reader_lists l where l.id = reader_list_books.list_id and l.user_id = (select auth.uid()))
) with check (
  exists (select 1 from public.reader_lists l where l.id = reader_list_books.list_id and l.user_id = (select auth.uid()))
);
drop policy if exists list_owner_remove_comment on public.reader_comments;
create policy list_owner_remove_comment on public.reader_comments for delete to authenticated using (
  exists (select 1 from public.reader_lists l where l.id = reader_comments.list_id and l.user_id = (select auth.uid()))
);
commit;

-- Publish only the text selected by the list owner. Private notebook rows stay separate.
begin;
create table if not exists public.reader_list_passages (
  list_id uuid not null references public.reader_lists(id) on delete cascade,
  entry_id text not null check (length(entry_id) > 0),
  kind text not null check (kind in ('highlight', 'note')),
  book_title text not null,
  body text not null check (length(trim(body)) > 0),
  created_at timestamptz not null default now(),
  primary key (list_id, entry_id, kind)
);
alter table public.reader_list_passages enable row level security;
revoke all on public.reader_list_passages from public, anon, authenticated;
grant select, insert, delete on public.reader_list_passages to authenticated;
grant update(list_id, entry_id, kind, book_title, body) on public.reader_list_passages to authenticated;

drop policy if exists community_read on public.reader_list_passages;
create policy community_read on public.reader_list_passages for select to authenticated using (true);
drop policy if exists owner_write on public.reader_list_passages;
create policy owner_write on public.reader_list_passages for all to authenticated
  using (exists (select 1 from public.reader_lists l where l.id = list_id and l.user_id = (select auth.uid())))
  with check (exists (select 1 from public.reader_lists l where l.id = list_id and l.user_id = (select auth.uid())));
commit;

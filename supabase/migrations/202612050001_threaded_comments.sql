begin;

alter table public.reader_comments add column if not exists parent_id uuid;
create unique index if not exists reader_comments_list_id_id on public.reader_comments(list_id, id);
create index if not exists reader_comments_thread on public.reader_comments(list_id, parent_id, created_at, id);

do $$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.reader_comments'::regclass and conname = 'reader_comments_parent') then
    alter table public.reader_comments add constraint reader_comments_parent
      foreign key (list_id, parent_id) references public.reader_comments(list_id, id) on delete set null (parent_id);
  end if;
end $$;

-- Only previously posted comments can receive replies, including for bulk inserts.
-- The original grants allow inserts and deletions but no client reparenting.
create or replace function public.require_posted_comment_parent() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if not exists (select from public.reader_comments where id = new.parent_id and list_id = new.list_id) then
    raise exception 'Reply parent must already exist in this list' using errcode = '23503';
  end if;
  return new;
end $$;
revoke all on function public.require_posted_comment_parent() from public, anon, authenticated;
drop trigger if exists require_posted_parent on public.reader_comments;
create trigger require_posted_parent before insert on public.reader_comments for each row
  when (new.parent_id is not null) execute function public.require_posted_comment_parent();

create or replace view public.reader_comment_threads with (security_invoker = true) as
  select c.id, c.list_id, c.parent_id, c.user_id, c.body, c.created_at, p.handle,
    (select count(*) from public.reader_comments child where child.list_id = c.list_id and child.parent_id = c.id) as reply_count
  from public.reader_comments c join public.reader_profiles p on p.user_id = c.user_id;

revoke all on public.reader_comment_threads from public, anon, authenticated;
grant select on public.reader_comment_threads to authenticated;
commit;

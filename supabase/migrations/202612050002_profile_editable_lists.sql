begin;

alter table public.reader_profiles add column if not exists avatar text
  check (avatar is null or (length(avatar) <= 100000 and avatar ~ '^data:image/jpeg;base64,[A-Za-z0-9+/]+={0,2}$'));
grant update(avatar) on public.reader_profiles to authenticated;

-- Existing lists were public. New Folio clients send an explicit choice.
alter table public.reader_lists add column if not exists is_public boolean not null default true;
grant update(name, is_public) on public.reader_lists to authenticated;

drop policy if exists list_visibility on public.reader_lists;
create policy list_visibility on public.reader_lists as restrictive for select to authenticated
  using (is_public or user_id = (select auth.uid()));

do $$
declare relation text;
begin
  foreach relation in array array['reader_list_books','reader_list_passages','reader_comments'] loop
    execute format('drop policy if exists visible_list on public.%I', relation);
    execute format('create policy visible_list on public.%I as restrictive for all to authenticated
      using (exists (select 1 from public.reader_lists l where l.id = list_id))
      with check (exists (select 1 from public.reader_lists l where l.id = list_id))', relation);
  end loop;
end $$;

-- Save metadata and any newly selected books together using existing owner policies.
create or replace function public.save_reader_list(p_id uuid, p_name text, p_public boolean, p_books jsonb, p_new boolean)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  if p_new then
    insert into public.reader_lists(id, name, is_public) values (p_id, p_name, p_public)
      on conflict (id) do update set name = excluded.name, is_public = excluded.is_public
        where reader_lists.user_id = (select auth.uid());
  else
    update public.reader_lists set name = p_name, is_public = p_public
      where id = p_id and user_id = (select auth.uid());
  end if;
  if not exists (select 1 from public.reader_lists where id = p_id and user_id = (select auth.uid())) then
    raise exception 'List unavailable' using errcode = '42501';
  end if;
  insert into public.reader_list_books(list_id, book_key, title, author)
    select p_id, book_key, title, author
    from jsonb_to_recordset(p_books) as b(book_key text, title text, author text)
    on conflict (list_id, book_key) do nothing;
end $$;

revoke all on function public.save_reader_list(uuid, text, boolean, jsonb, boolean) from public, anon, authenticated;
grant execute on function public.save_reader_list(uuid, text, boolean, jsonb, boolean) to authenticated;
commit;

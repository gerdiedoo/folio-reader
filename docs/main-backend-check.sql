-- READ ONLY: run in the MAIN Folio project's Supabase SQL Editor.
-- This reads schema/permission metadata only. It does not read personal books,
-- change data, or apply a migration. PASS establishes object/permission presence,
-- not successful Google OAuth or two-account behavior.
with targets(table_name, boundary) as (
  values ('folio_books','folio_owner_boundary'),
         ('folio_highlights','folio_owner_boundary'),
         ('folio_lexicon','folio_owner_boundary'),
         ('folio_reading_goals','folio_owner_boundary'),
         ('folio_reading_settings','folio_owner_boundary'),
         ('library_backups','folio_owner_boundary'),
         ('folio_records','folio_records_boundary')
), relations as (
  select t.*, c.oid, c.relrowsecurity
  from targets t
  left join pg_namespace n on n.nspname='public'
  left join pg_class c on c.relnamespace=n.oid and c.relname=t.table_name
), endpoint as (
  select p.oid, p.prosecdef, p.proconfig
  from (select to_regprocedure('public.folio_write_record(uuid,text,text,jsonb,bigint,uuid)') as oid) wanted
  left join pg_proc p on p.oid=wanted.oid
), checks as (
  select table_name || ': table exists and RLS is enabled' as check_name,
         coalesce(oid is not null and relrowsecurity,false) as passed
  from relations
  union all
  select r.table_name || ': restrictive owner-boundary policy exists',
         exists(select 1 from pg_policies p where p.schemaname='public'
           and p.tablename=r.table_name and p.policyname=r.boundary
           and p.permissive='RESTRICTIVE' and 'authenticated'::name=any(p.roles))
  from relations r
  union all
  select 'Revision sync: authenticated RPC exists with its configured search path',
         coalesce(oid is not null and prosecdef and 'search_path=pg_catalog'=any(proconfig)
           and has_function_privilege('authenticated',oid,'EXECUTE'),false)
  from endpoint
  union all
  select 'Revision sync: anonymous RPC execution is denied',
         coalesce(oid is not null and not has_function_privilege('anon',oid,'EXECUTE'),false)
  from endpoint
  union all
  select 'Revision sync: authenticated direct table writes are denied',
         coalesce(oid is not null and not has_table_privilege('authenticated',oid,'INSERT')
           and not has_table_privilege('authenticated',oid,'UPDATE')
           and not has_table_privilege('authenticated',oid,'DELETE'),false)
  from relations where table_name='folio_records'
  union all
  select 'Revision sync: authenticated change-feed reads are allowed',
         coalesce(oid is not null and has_table_privilege('authenticated',oid,'SELECT'),false)
  from relations where table_name='folio_records'
  union all
  select 'Revision sync: anonymous change-feed reads are denied',
         coalesce(oid is not null and not has_table_privilege('anon',oid,'SELECT'),false)
  from relations where table_name='folio_records'
)
select check_name, case when passed then 'PASS' else 'CHECK SETUP' end as result
from checks order by check_name;

-- Apply after 202612040001_community.sql in each Folio project.
begin;

-- The view owner reads the two community tables. Guests receive only this
-- projection of published reviews; they need no grants on the base tables.
create or replace view public.reader_public_reviews
with (security_invoker = false, security_barrier = true) as
select r.book_key, r.title, r.author, p.handle, r.rating, r.body, r.created_at
from public.reader_reviews r
join public.reader_profiles p on p.user_id = r.user_id;

revoke all privileges on public.reader_public_reviews from public, anon, authenticated;
grant usage on schema public to anon;
grant select on public.reader_public_reviews to anon, authenticated;

commit;

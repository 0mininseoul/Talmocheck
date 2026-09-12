-- Read-only deployment audit: no private row contents or credentials.
with tables as (
select c.relname as table_name, c.relrowsecurity as rls_enabled,
  has_table_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,DELETE') as anon_access,
  has_table_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,DELETE') as authenticated_access
from pg_class c join pg_namespace n on n.oid=c.relnamespace
where n.nspname='public' and c.relkind='r'
order by c.relname
), functions as (

select proname as function_name,
  has_function_privilege('anon',p.oid,'EXECUTE') as anon_execute,
  has_function_privilege('authenticated',p.oid,'EXECUTE') as authenticated_execute,
  prosecdef as security_definer,
  p.proconfig as function_settings
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public'
  and not exists (select 1 from pg_depend d where d.classid='pg_proc'::regclass and d.objid=p.oid and d.deptype='e')
order by proname
), bucket as (

select id, public from storage.buckets where id='analysis-private'
), objects as (
select count(*) as remaining_objects, coalesce(sum((metadata->>'size')::bigint),0) as stored_bytes
from storage.objects where bucket_id='analysis-private'
)
select jsonb_build_object(
  'tables',(select jsonb_agg(to_jsonb(t)) from tables t),
  'functions',(select jsonb_agg(to_jsonb(f)) from functions f),
  'bucket',(select to_jsonb(b) from bucket b),
  'objects',(select to_jsonb(o) from objects o)
) as audit;

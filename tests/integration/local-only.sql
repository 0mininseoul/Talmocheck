-- LOCAL INTEGRATION ONLY. Never place this file in the production migrations folder.
create function public.fixture_runtime_identity() returns text language sql immutable as $$ select 'hair-loss-fixture-isolated'::text $$;
revoke all on function public.fixture_runtime_identity() from public,anon,authenticated;
grant execute on function public.fixture_runtime_identity() to service_role;
-- Normal workers cannot consume any jobs from this isolated database.
create or replace function public.claim_job() returns jsonb language plpgsql as $$
begin raise exception 'Normal workers are forbidden in the isolated fixture runtime'; end $$;
create or replace function public.claim_fixture_job(p_ids uuid[]) returns jsonb language plpgsql security invoker set search_path='' as $$
declare candidate record; j public.jobs; a jsonb; expected text;
begin
 -- The aggregate is always locked BEFORE its job, matching save_analysis.
 -- Read candidates without locking, then refresh both rows under their locks.
 for candidate in select id,analysis_id from public.jobs where analysis_id=any(p_ids) and status in ('pending','running') order by created_at loop
  select document into a from public.analyses where id=candidate.analysis_id for update skip locked;
  if not found then continue;end if;
  select * into j from public.jobs where id=candidate.id and status in ('pending','running') for update skip locked;
  if not found then continue;end if;
  expected:=case when j.kind='analysis' then a->>'generation' else (a->>'generation')||'.'||(a->>'answerVersion')||'.'||coalesce(a->>'characterAttempt','0') end;
  if a->>'deletedAt' is not null or (a->>'expiresAt')::timestamptz<=now() or j.version<>expected then update public.jobs set status='cancelled' where id=j.id;continue;end if;
  if j.status='running' and j.lease_until>now() then continue;end if;
  if j.status='running' and (j.kind='character' or j.attempts>=2) then
   update public.jobs set status='failed' where id=j.id;
   if j.kind='character' then a:=jsonb_set(a,'{report,character,status}','"failed"');else a:=jsonb_set(a,'{status}','"failed"');end if;
   update public.analyses set revision=revision+1,document=jsonb_set(a,'{revision}',to_jsonb(revision+1)) where id=j.analysis_id;
   update public.reports r set document=x.document->'report' from public.analyses x where x.id=j.analysis_id and r.analysis_id=x.id and x.document->'report' is not null;
   continue;
  end if;
  update public.jobs set status='running',attempts=attempts+1,lease_token=gen_random_uuid(),lease_until=now()+interval '4 minutes' where id=j.id returning * into j;
  return to_jsonb(j);
 end loop;
 return null;
end $$;

revoke all on function public.claim_fixture_job(uuid[]) from public,anon,authenticated;
grant execute on function public.claim_fixture_job(uuid[]) to service_role;

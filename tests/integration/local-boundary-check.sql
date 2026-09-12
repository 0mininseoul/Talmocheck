-- Verification body: run after BEGIN + local-only.sql in hair_sql_verify only.
-- The invoking command appends ROLLBACK, so functions and fixtures never persist.
set local role service_role;
do $$
declare
 older_id uuid:=gen_random_uuid();
 fixture_id uuid:=gen_random_uuid();
 target_id uuid;
 document jsonb;
 older_before jsonb;
 claimed jsonb;
 rejected boolean:=false;
 row_status text;
 row_attempts integer;
begin
 if public.fixture_runtime_identity()<>'hair-loss-fixture-isolated' then
  raise exception 'Wrong isolated fixture identity';
 end if;
 foreach target_id in array array[older_id,fixture_id] loop
  document:=jsonb_build_object(
   'id',target_id,'generation',1,'answerVersion',0,'characterAttempt',0,
   'revision',0,'status','analyzing','expiresAt',now()+interval '1 day','deletedAt',null
  );
  insert into public.analyses(id,document,revision,created_at) values(target_id,document,0,now());
  if not public.save_analysis(target_id,0,jsonb_set(document,'{revision}','1'),
    '[{"kind":"analysis","version":"1"}]',null,null,false) then
   raise exception 'Could not enqueue local fixture';
  end if;
 end loop;
 update public.jobs set created_at=now()-interval '1 hour' where analysis_id=older_id;
 select a.document into older_before from public.analyses a where id=older_id;

 -- A normal runtime worker is denied even while actual fixture jobs are pending.
 begin
  perform public.claim_job();
 exception when raise_exception then
  if sqlerrm<>'Normal workers are forbidden in the isolated fixture runtime' then raise;end if;
  rejected:=true;
 end;
 if not rejected then raise exception 'Normal worker consumed a fixture job';end if;
 if exists(select 1 from public.jobs where analysis_id=any(array[older_id,fixture_id]) and (status<>'pending' or attempts<>0)) then
  raise exception 'Normal claim changed queued work';
 end if;
 if public.claim_fixture_job(array[]::uuid[]) is not null then raise exception 'Empty run claimed work';end if;
 claimed:=public.claim_fixture_job(array[fixture_id]);
 if claimed->>'analysis_id'<>fixture_id::text or claimed->>'attempts'<>'1' or claimed->>'status'<>'running' then
  raise exception 'Run-owned claim did not select exactly its fixture';
 end if;
 if public.claim_fixture_job(array[fixture_id]) is not null then raise exception 'Active lease claimed twice';end if;
 select status,attempts into row_status,row_attempts from public.jobs where analysis_id=older_id;
 if row_status<>'pending' or row_attempts<>0 then raise exception 'Older excluded job was changed';end if;
 if (select a.document from public.analyses a where id=older_id) is distinct from older_before then
  raise exception 'Older excluded analysis was changed';
 end if;
 raise notice 'PASS: real SQL normal-worker denial, empty-run denial, run-owned atomic claim, active-lease exclusion and older unrelated job/document preservation';
end $$;
reset role;
do $$
begin
 if has_function_privilege('anon','public.claim_fixture_job(uuid[])','EXECUTE') or
    has_function_privilege('authenticated','public.claim_fixture_job(uuid[])','EXECUTE') or
    has_function_privilege('anon','public.fixture_runtime_identity()','EXECUTE') then
  raise exception 'Fixture-only RPC exposed to public roles';
 end if;
 raise notice 'PASS: fixture RPCs remain service-role only';
end $$;

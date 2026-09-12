-- Verification body: run after BEGIN + local-only.sql in hair_sql_verify only.
-- The invoking command appends ROLLBACK, so functions and fixtures never persist.
insert into auth.users(id,instance_id,aud,role,email,encrypted_password,created_at,updated_at)
values
('33333333-3333-4333-8333-333333333333','00000000-0000-0000-0000-000000000000','authenticated','authenticated','profile-fixture@example.test','',now(),now()),
('55555555-5555-4555-8555-555555555555','00000000-0000-0000-0000-000000000000','authenticated','authenticated','profile-blocked@example.test','',now(),now());
set local role service_role;
do $$
declare
 profile_id uuid:='33333333-3333-4333-8333-333333333333';
 blocked_id uuid:='55555555-5555-4555-8555-555555555555';
 saved jsonb;
 removed text[];
 cross_user_rejected boolean:=false;
 blocked_save_rejected boolean:=false;
 scheduled jsonb;
 save_definition text;
 block_definition text;
begin
 saved:=public.save_member_profile(profile_id,'{"nickname":"fixture"}'::jsonb,null);
 if saved->'document'->>'nickname'<>'fixture' or saved->>'completedAt' is not null then raise exception 'Incomplete profile save failed';end if;
 saved:=public.save_member_profile(profile_id,'{"nickname":"fixture","email":"profile-fixture@example.test","name":"Fixture Member","gender":"male","birthyear":"1990","phoneNumber":"+821012345678","profileImageSource":"kakao","termsAccepted":true,"privacyAccepted":true}'::jsonb,now());
 if saved->>'completedAt' is null or public.admin_get_member_profile(profile_id) is distinct from public.get_member_profile(profile_id) then raise exception 'Completed/admin profile lookup failed';end if;
 insert into public.member_profile_media(user_id,path,width,height,byte_size,mime_type)
 values(profile_id,'profiles/'||profile_id::text||'/avatar.webp',256,256,123,'image/webp');
 begin
  update public.member_profile_media set path='profiles/44444444-4444-4444-8444-444444444444/avatar.webp' where user_id=profile_id;
 exception when check_violation then cross_user_rejected:=true;
 end;
 if not cross_user_rejected then raise exception 'Cross-user profile path accepted';end if;
 removed:=public.delete_member_profile(profile_id);
 if removed<>array['profiles/'||profile_id::text||'/avatar.webp'] or public.get_member_profile(profile_id) is not null then raise exception 'Profile delete failed';end if;
 if not exists(select 1 from public.member_profile_media_transfers where user_id=profile_id and cleanup_requested) then raise exception 'Profile object cleanup tombstone missing';end if;
 update public.member_profile_media_transfers set checked_at=now()-interval '1 hour' where user_id=profile_id;
 if not exists(select 1 from public.runtime_due_profile_media_transfers() where user_id=profile_id) then raise exception 'Profile cleanup tombstone absent from due-work RPC';end if;
 scheduled:=public.runtime_next_work(false);
 if (scheduled->>'delaySeconds')::integer<0 or (scheduled->>'delaySeconds')::integer>3600 or (scheduled->>'paid')::boolean then raise exception 'Profile cleanup tombstone is unreachable from bounded runtime scheduler';end if;
 delete from public.member_profile_media_transfers where user_id=profile_id;
 perform public.save_member_profile(profile_id,'{"nickname":"fixture"}'::jsonb,null);
 perform public.block_account(profile_id);
 if not exists(select 1 from public.revoked_accounts where user_id=profile_id) or public.get_member_profile(profile_id) is not null then raise exception 'Service-role account block did not revoke and delete profile';end if;
 perform public.block_account(blocked_id);
 begin
  perform public.save_member_profile(blocked_id,'{"nickname":"too-late"}'::jsonb,null);
 exception when others then blocked_save_rejected:=true;
 end;
 if not blocked_save_rejected or public.get_member_profile(blocked_id) is not null then raise exception 'Profile save resurrected a previously revoked account';end if;
 save_definition:=pg_get_functiondef('public.save_member_profile(uuid,jsonb,timestamp with time zone)'::regprocedure);
 block_definition:=pg_get_functiondef('public.block_account(uuid)'::regprocedure);
 if strpos(save_definition,'pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user::text,0))')=0 or strpos(block_definition,'pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user::text,0))')=0 then raise exception 'Profile save and account block do not share the per-user transaction lock';end if;
 if strpos(save_definition,'pg_advisory_xact_lock')>strpos(save_definition,'exists(select 1 from public.revoked_accounts') or strpos(block_definition,'pg_advisory_xact_lock')>strpos(block_definition,'insert into public.revoked_accounts') then raise exception 'Per-user lock is acquired after mutable account state';end if;
 raise notice 'PASS: service-role profile create/read/update/admin lookup/delete and durable media cleanup';
end $$;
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
do $$
declare privilege text;role_name text;function_signature text;
begin
 foreach privilege in array array['SELECT','INSERT','UPDATE','DELETE'] loop
  if has_table_privilege('anon','public.member_profiles',privilege) or
     has_table_privilege('authenticated','public.member_profiles',privilege) or
     has_table_privilege('anon','public.member_profile_media',privilege) or
     has_table_privilege('authenticated','public.member_profile_media',privilege) or
     has_table_privilege('anon','public.member_profile_media_transfers',privilege) or
     has_table_privilege('authenticated','public.member_profile_media_transfers',privilege) then
   raise exception 'Profile table privilege % exposed to public roles',privilege;
  end if;
 end loop;
 foreach role_name in array array['anon','authenticated'] loop
  foreach function_signature in array array['public.get_member_profile(uuid)','public.save_member_profile(uuid,jsonb,timestamp with time zone)','public.delete_member_profile(uuid)','public.admin_get_member_profile(uuid)','public.commit_member_profile_photo(text)','public.block_account(uuid)','public.claim_guest(text,uuid)','public.runtime_due_profile_media_transfers()','public.create_analysis(uuid,jsonb,uuid)'] loop
   if has_function_privilege(role_name,function_signature,'EXECUTE') then raise exception 'Private profile RPC % exposed to %',function_signature,role_name;end if;
  end loop;
 end loop;
 if not has_table_privilege('service_role','public.member_profiles','SELECT') or
    not has_function_privilege('service_role','public.save_member_profile(uuid,jsonb,timestamp with time zone)','EXECUTE') or
    not has_function_privilege('service_role','public.block_account(uuid)','EXECUTE') or
    not has_function_privilege('service_role','public.claim_guest(text,uuid)','EXECUTE') or
    not has_function_privilege('service_role','public.create_analysis(uuid,jsonb,uuid)','EXECUTE') then
  raise exception 'Service role profile access missing';
 end if;
 if exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname=any(array['member_profiles','member_profile_media','member_profile_media_transfers']) and not c.relrowsecurity) then raise exception 'Profile table missing RLS';end if;
 if (select b.public from storage.buckets b where b.id='analysis-private') is distinct from false then raise exception 'Profile bucket is public or missing';end if;
 raise notice 'PASS: member profile tables and RPCs remain service-role only';
end $$;

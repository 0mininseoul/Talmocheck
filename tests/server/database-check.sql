-- Run only against the dedicated local test database after applying the migration.
-- Rolls back its synthetic rows. Does not call Auth, AI, or Storage APIs.
begin;
set local role service_role;
do $$
declare test_id uuid:=gen_random_uuid(); doc jsonb; claimed jsonb; shared jsonb; shared_again jsonb; ok boolean; n integer;
begin
 doc:=jsonb_build_object('id',test_id,'generation',1,'answerVersion',1,'characterAttempt',0,'revision',0,'status','analyzing','expiresAt',now()+interval '30 days','deletedAt',null,'answers',jsonb_build_object('age',24));
 insert into public.analyses values(test_id,doc,0,now());
 ok:=public.save_analysis(test_id,0,jsonb_set(doc,'{revision}','1'),'[{"kind":"analysis","version":"1"}]',null,null,false);
 if not ok then raise exception 'initial CAS failed';end if;
 ok:=public.save_analysis(test_id,0,doc,'[]',null,null,false);
 if ok then raise exception 'stale CAS accepted';end if;
 claimed:=public.claim_job();
 if claimed->>'analysis_id'<>test_id::text or claimed->>'attempts'<>'1' then raise exception 'claim mismatch';end if;
 if public.claim_job() is not null then raise exception 'duplicate active claim';end if;
 select document into doc from public.analyses where analyses.id=test_id;
 doc:=jsonb_set(jsonb_set(doc,'{revision}','2'),'{status}','"ready"');
 ok:=public.save_analysis(test_id,1,doc,'[]',(claimed->>'id')::uuid,(claimed->>'lease_token')::uuid,false);
 if not ok then raise exception 'valid lease completion failed';end if;
 ok:=public.save_analysis(test_id,2,doc,'[]',(claimed->>'id')::uuid,(claimed->>'lease_token')::uuid,false);
 if ok then raise exception 'duplicate completion accepted';end if;
 if not public.consume_limits(array['test-limit'],1) then raise exception 'initial quota rejected';end if;
 if public.consume_limits(array['test-limit'],1) then raise exception 'quota exceeded';end if;
 select count(*) into n from public.answers where analysis_id=test_id;
 if n<>1 then raise exception 'answers snapshot not stored';end if;
 shared:=public.save_share(jsonb_build_object('analysisId',test_id,'audience','guest','token','first-token','title','safe title','description','safe copy','expiresAt',doc->>'expiresAt'));
 shared_again:=public.save_share(jsonb_build_object('analysisId',test_id,'audience','guest','token','second-token','title','safe title','description','safe copy','expiresAt',doc->>'expiresAt'));
 if shared->>'token'<>shared_again->>'token' then raise exception 'unchanged share not reused';end if;
 perform public.save_share(jsonb_build_object('analysisId',test_id,'audience','full','token','full-token','title','full title','description','safe copy','expiresAt',doc->>'expiresAt'));
 select count(*) into n from public.shares where analysis_id=test_id;
 if n<>2 then raise exception 'share snapshot bound';end if;
end $$;
reset role;
do $$
declare t text;begin
 foreach t in array array['guests','analyses','photos','answers','reports','jobs','shares','events','daily_counters','revoked_accounts','storage_transfers'] loop
  if has_table_privilege('anon','public.'||t,'select') or has_table_privilege('authenticated','public.'||t,'select') then raise exception 'public table permission: %',t;end if;
  if not (select relrowsecurity from pg_class where oid=('public.'||t)::regclass) then raise exception 'missing RLS %',t;end if;
 end loop;
 if has_function_privilege('anon','public.claim_job()','execute') or has_function_privilege('authenticated','public.claim_job()','execute') then raise exception 'public RPC execution';end if;
end $$;
rollback;

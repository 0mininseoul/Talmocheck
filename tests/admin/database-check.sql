-- Local fixture harness uses a minimal storage.objects stub. Run as supabase_admin
-- in repo-owned hair_sql_verify only; everything below rolls back.
begin;
insert into public.analyses(id,document,created_at) values('77777777-7777-4777-8777-777777777771',jsonb_build_object('id','77777777-7777-4777-8777-777777777771','createdAt',now(),'expiresAt',now()+interval '1 day','deletedAt',null,'userId',null,'guestHash','private-hash','status','ready','generation',1,'revision',0,'photos','[]'::jsonb,'report','{"score":40}'::jsonb),now());
insert into storage.objects(bucket_id,name,metadata) values('analysis-private','77777777-7777-4777-8777-777777777771/photo.webp','{"size":123}'::jsonb),('analysis-private','77777777-7777-4777-8777-777777777771/thumb.webp','{"size":45}'::jsonb);
set local role service_role;
do $$ declare r jsonb; first_batch jsonb; second_batch jsonb;begin
 if has_table_privilege('anon','public.ai_requests','select') or has_table_privilege('authenticated','public.analytics_outbox','select') or has_function_privilege('anon','public.admin_overview(timestamptz,timestamptz)','execute') then raise exception 'operational privilege leak';end if;
 r:=public.admin_list('analyses',1,20,'{"analysisId":"77777777-7777-4777-8777-777777777771"}');if (r->>'total')::int<>1 then raise exception 'analysis pagination';end if;
 r:=public.admin_overview(now()-interval '1 day',now()+interval '1 second');if (r#>>'{storage,bytes}')::int<>168 or (r#>>'{storage,objectCount}')::int<>2 then raise exception 'actual storage aggregate %',r;end if;
 insert into public.ai_requests(id,analysis_id,started_at,document) values('77777777-7777-4777-8777-777777777772','77777777-7777-4777-8777-777777777771',now(),jsonb_build_object('id','77777777-7777-4777-8777-777777777772','provider','vertex','model','gemini-3.5-flash','kind','observation','demo',false,'status','pending','estimatedUsd',null));
 r:=public.admin_ai_usage(now()-interval '1 minute',now()+interval '1 minute');if (r->>'unknownRequests')::int<>1 or (r->>'estimatedUsd')::numeric<>0 then raise exception 'unknown cost aggregate';end if;
 perform public.settle_ai_request('77777777-7777-4777-8777-777777777772','{"status":"succeeded","model":"gemini-3.5-flash","kind":"observation","demo":false,"estimatedUsd":0.01}'::jsonb);
 r:=public.admin_ai_usage(now()-interval '1 minute',now()+interval '1 minute');if (r->>'unknownRequests')::int<>0 or (r->>'estimatedUsd')::numeric<>0.01 then raise exception 'settled cost aggregate';end if;
 update public.analyses set document=jsonb_set(document,'{deletedAt}',to_jsonb(now())) where id='77777777-7777-4777-8777-777777777771';
 perform public.settle_ai_request('77777777-7777-4777-8777-777777777772','{"status":"succeeded","analysisId":"77777777-7777-4777-8777-777777777771","userId":"77777777-7777-4777-8777-777777777777","estimatedUsd":0.01}'::jsonb);
 if exists(select 1 from public.ai_requests where id='77777777-7777-4777-8777-777777777772' and (analysis_id is not null or user_id is not null or document->>'analysisId' is not null or document->>'userId' is not null)) then raise exception 'late meter relink';end if;
 perform public.enqueue_analytics_event('{"event_type":"landing_view","insert_id":"77777777-7777-4777-8777-777777777773","event_properties":{"environment":"production"}}','fixture-session','{"utm_source":"fixture"}','pending');
 perform public.enqueue_analytics_event('{"event_type":"landing_view","insert_id":"77777777-7777-4777-8777-777777777773","event_properties":{"environment":"production"}}','fixture-session','{"utm_source":"replacement"}','pending');
 first_batch:=public.claim_analytics_events();second_batch:=public.claim_analytics_events();if jsonb_array_length(first_batch)<>1 or jsonb_array_length(second_batch)<>0 then raise exception 'double claim';end if;
 if first_batch#>>'{0,payload,event_properties,utm_source}'<>'fixture' then raise exception 'first touch overwritten';end if;
 perform public.finish_analytics_events(first_batch,'pending','rate_limited');
 if not exists(select 1 from public.analytics_outbox where id='77777777-7777-4777-8777-777777777773' and status='pending' and next_at>now()) then raise exception 'outbox retry missing';end if;
 perform public.finish_analytics_events(first_batch,'sent',null);
 if exists(select 1 from public.analytics_outbox where id='77777777-7777-4777-8777-777777777773' and status='sent') then raise exception 'stale lease completed';end if;
 perform public.prune_operations();
 raise notice 'admin SQL permissions, pagination, Storage aggregate, AI settlement/unlink and outbox checks passed';
end $$;
rollback;

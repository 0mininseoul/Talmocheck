alter table public.jobs add column last_processed_at timestamptz,add column safe_error text;
create function public.stamp_job_processing() returns trigger language plpgsql security invoker set search_path='' as $$
begin if new.status='running' then new.safe_error:=null;end if;if old.status='running' and new.status<>'running' then new.last_processed_at:=now();end if;return new;end $$;
create trigger stamp_job_processing before update on public.jobs for each row execute function public.stamp_job_processing();
revoke all on function public.stamp_job_processing() from public,anon,authenticated;
grant execute on function public.stamp_job_processing() to service_role;

-- Operational records contain no prompts, provider bodies, answers, photos, or email.
create table public.ai_requests (
 id uuid primary key, analysis_id uuid references public.analyses(id) on delete set null,
 user_id uuid references auth.users(id) on delete set null, started_at timestamptz not null default now(), document jsonb not null
);
create index ai_requests_started_idx on public.ai_requests(started_at desc,id desc);
create index ai_requests_analysis_idx on public.ai_requests(analysis_id);
create index ai_requests_user_idx on public.ai_requests(user_id);
create index ai_requests_job_idx on public.ai_requests((document->>'jobId'));
create table public.admin_audit(id uuid primary key,admin_id uuid not null,action text not null,target_id uuid not null,outcome text not null check(outcome in ('started','success','failed')),created_at timestamptz not null default now());
create index admin_audit_created_idx on public.admin_audit(created_at);
create table public.analytics_sessions(session_key text primary key,properties jsonb not null,created_at timestamptz not null default now());
create table public.analytics_outbox (
 id uuid primary key,payload jsonb not null,status text not null check(status in ('local','pending','sending','sent','failed')),
 attempts integer not null default 0,lease uuid,lease_until timestamptz,next_at timestamptz not null default now(),
 error text,created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
create index analytics_outbox_pending_idx on public.analytics_outbox(status,next_at,created_at);
create index analyses_admin_created_idx on public.analyses(created_at desc,id desc);
create index analyses_admin_status_idx on public.analyses((document->>'status'));
do $$ declare t text; begin foreach t in array array['ai_requests','admin_audit','analytics_sessions','analytics_outbox'] loop execute format('alter table public.%I enable row level security',t);execute format('revoke all on public.%I from public,anon,authenticated',t);execute format('grant all on public.%I to service_role',t);end loop;end $$;

-- Keep duplicated DTO linkage synchronized, including FK ON DELETE SET NULL updates.
create function public.sync_ai_request_links() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if tg_op='UPDATE' and (old.user_id is not null and new.user_id is null or old.analysis_id is not null and new.analysis_id is null) then new.analysis_id:=null;new.user_id:=null;end if;
 if new.analysis_id is not null and not exists(select 1 from public.analyses a where a.id=new.analysis_id and a.document->>'deletedAt' is null and (a.document->>'expiresAt')::timestamptz>now()) then new.analysis_id:=null;new.user_id:=null;end if;
 if new.user_id is not null and exists(select 1 from public.revoked_accounts r where r.user_id=new.user_id) then new.analysis_id:=null;new.user_id:=null;end if;
 if new.analysis_id is null then new.document:=jsonb_set(new.document,'{jobId}','null'::jsonb);end if;
 new.document:=jsonb_set(jsonb_set(new.document,'{analysisId}',coalesce(to_jsonb(new.analysis_id::text),'null'::jsonb)),'{userId}',coalesce(to_jsonb(new.user_id::text),'null'::jsonb));return new;
end $$;
create trigger ai_request_links before insert or update on public.ai_requests for each row execute function public.sync_ai_request_links();
create function public.unlink_ai_requests(p_analysis uuid,p_user uuid) returns void language sql security invoker set search_path='' as $$
 update public.ai_requests set analysis_id=null,user_id=null where (p_analysis is not null and analysis_id=p_analysis) or (p_user is not null and user_id=p_user);
$$;
create function public.unlink_deleted_analysis_usage() returns trigger language plpgsql security invoker set search_path='' as $$
begin if new.document->>'deletedAt' is not null and old.document->>'deletedAt' is null then perform public.unlink_ai_requests(new.id,null);end if;return new;end $$;
create trigger unlink_deleted_analysis_usage after update on public.analyses for each row execute function public.unlink_deleted_analysis_usage();
create function public.settle_ai_request(p_id uuid,p_document jsonb) returns void language plpgsql security invoker set search_path='' as $$
begin update public.ai_requests set document=p_document where id=p_id;if not found then raise exception 'request missing';end if;end $$;

create function public.admin_list(p_kind text,p_page integer,p_limit integer,p_filters jsonb default '{}'::jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$
declare result jsonb; total_rows bigint; off_value integer;begin
 if p_page<1 or p_page>100000 or p_limit<1 or p_limit>50 then raise exception 'invalid pagination';end if;
 off_value:=(p_page-1)*p_limit;
 if p_kind='analyses' then
  with filtered as (
   select a.* from public.analyses a where a.document->>'deletedAt' is null and (a.document->>'expiresAt')::timestamptz>now()
    and (a.document->>'userId' is null or not exists(select 1 from public.revoked_accounts r where r.user_id::text=a.document->>'userId'))
    and (p_filters->>'status' is null or a.document->>'status'=p_filters->>'status')
    and (p_filters->>'analysisId' is null or a.id=(p_filters->>'analysisId')::uuid)
    and (p_filters->>'userId' is null or a.document->>'userId'=p_filters->>'userId')
  ), page_rows as (select document,created_at,id from filtered order by created_at desc,id desc limit p_limit offset off_value)
  select (select count(*) from filtered),coalesce((select jsonb_agg(document order by created_at desc,id desc) from page_rows),'[]'::jsonb) into total_rows,result;
 elsif p_kind='jobs' then
  with job_rows as (select j.*,case when j.status='done' and j.safe_error is not null then 'failed' else j.status end as display_status from public.jobs j), filtered as (select * from job_rows j where (p_filters->>'status' is null or j.display_status=p_filters->>'status') and (p_filters->>'analysisId' is null or j.analysis_id=(p_filters->>'analysisId')::uuid)),
  page_rows as (select * from filtered order by created_at desc,id desc limit p_limit offset off_value)
  select (select count(*) from filtered),coalesce((select jsonb_agg(jsonb_build_object('id',id,'analysisId',analysis_id,'kind',kind,'version',version,'status',display_status,'attempts',attempts,'createdAt',created_at,'lastProcessedAt',last_processed_at,'error',safe_error) order by created_at desc,id desc) from page_rows),'[]'::jsonb) into total_rows,result;
 elsif p_kind='requests' then
  with filtered as (select * from public.ai_requests r where (p_filters->>'status' is null or r.document->>'status'=p_filters->>'status') and (p_filters->>'analysisId' is null or r.analysis_id=(p_filters->>'analysisId')::uuid) and (p_filters->>'from' is null or r.started_at>=(p_filters->>'from')::timestamptz) and (p_filters->>'to' is null or r.started_at<=(p_filters->>'to')::timestamptz)),
  page_rows as (select * from filtered order by started_at desc,id desc limit p_limit offset off_value)
  select (select count(*) from filtered),coalesce((select jsonb_agg(document order by started_at desc,id desc) from page_rows),'[]'::jsonb) into total_rows,result;
 else raise exception 'invalid list kind';end if;
 return jsonb_build_object('items',result,'page',p_page,'limit',p_limit,'total',total_rows,'hasMore',off_value+p_limit<total_rows);
end $$;

create function public.admin_overview(p_from timestamptz,p_to timestamptz) returns jsonb language sql security invoker set search_path='' as $$
 select jsonb_build_object(
 'analyses',(select count(*) from public.analyses where created_at between p_from and p_to),
 'ready',(select count(*) from public.analyses where created_at between p_from and p_to and document->>'status'='ready'),
 'failed',(select count(*) from public.analyses where created_at between p_from and p_to and document->>'status'='failed'),
 'records',(select count(*) from public.analyses a where document->>'userId' is not null and document->>'deletedAt' is null and (document->>'expiresAt')::timestamptz>now() and document->'report' is not null and document->'report'<>'null'::jsonb and not exists(select 1 from public.revoked_accounts r where r.user_id::text=a.document->>'userId')),
 'currentJobs',(select jsonb_build_object('pending',count(*) filter(where status='pending'),'running',count(*) filter(where status='running')) from public.jobs),
 'storage',(select jsonb_build_object('objectCount',count(*),'bytes',coalesce(sum(case when metadata->>'size' ~ '^[0-9]+$' then (metadata->>'size')::numeric else 0 end),0),'expiredObjects',count(*) filter(where exists(select 1 from public.photos p where p.path=o.name and p.expires_at<=now()))) from storage.objects o where bucket_id='analysis-private'),
 'expiry',(select jsonb_build_object('expiredAnalyses',count(*) filter(where (document->>'expiresAt')::timestamptz<=now()),'deletionPending',count(*) filter(where document->>'deletedAt' is not null)) from public.analyses),
 'lastProcessingAt',(select max(processed_at) from (select last_processed_at as processed_at from public.jobs union all select coalesce((document->>'endedAt')::timestamptz,started_at) from public.ai_requests) times),
 'dailyJobsUsed',coalesce((select count from public.daily_counters where key='global-ai' and day=(now() at time zone 'UTC')::date),0));
$$;
create function public.admin_ai_usage(p_from timestamptz,p_to timestamptz) returns jsonb language sql security invoker set search_path='' as $$
 with rows as (select *,nullif(document->>'estimatedUsd','')::numeric as cost from public.ai_requests where started_at between p_from and p_to and coalesce((document->>'demo')::boolean,false)=false),
 groups as (select (started_at at time zone 'Asia/Seoul')::date as day,document->>'model' as model,document->>'kind' as kind,count(*) as requests,coalesce(sum(cost),0) as usd,count(*) filter(where cost is null) as unknown from rows group by 1,2,3)
 select jsonb_build_object('requests',(select count(*) from rows),'estimatedUsd',(select coalesce(sum(cost),0) from rows),'unknownRequests',(select count(*) from rows where cost is null),'groups',coalesce((select jsonb_agg(jsonb_build_object('day',day,'model',model,'kind',kind,'requests',requests,'estimatedUsd',usd,'unknownRequests',unknown) order by day,model,kind) from groups),'[]'::jsonb));
$$;

create function public.enqueue_analytics_event(p_event jsonb,p_session text,p_acquisition jsonb,p_delivery text) returns void language plpgsql security invoker set search_path='' as $$
declare props jsonb;begin
 if p_delivery not in ('local','pending') then raise exception 'invalid delivery';end if;
 insert into public.analytics_sessions(session_key,properties) values(p_session,p_acquisition) on conflict do nothing;
 select properties into props from public.analytics_sessions where session_key=p_session;
 insert into public.events(event_id,name) values((p_event->>'insert_id')::uuid,p_event->>'event_type') on conflict do nothing;
 insert into public.analytics_outbox(id,payload,status) values((p_event->>'insert_id')::uuid,jsonb_set(p_event,'{event_properties}',props||coalesce(p_event->'event_properties','{}'::jsonb)),p_delivery) on conflict do nothing;
end $$;
create function public.claim_analytics_events() returns jsonb language plpgsql security invoker set search_path='' as $$
declare result jsonb;begin
 update public.analytics_outbox set status='failed',error='attempts_exhausted',lease=null,lease_until=null,updated_at=now() where status='sending' and lease_until<=now() and attempts>=5;
 with candidates as (select id from public.analytics_outbox where (status='pending' or status='sending' and lease_until<=now()) and next_at<=now() and attempts<5 and created_at>now()-interval '30 days' order by created_at,id limit 25 for update skip locked),
 claimed as (update public.analytics_outbox o set status='sending',attempts=attempts+1,lease=gen_random_uuid(),lease_until=now()+interval '30 seconds',updated_at=now() from candidates c where o.id=c.id returning o.*)
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'lease',lease,'payload',payload,'attempts',attempts)),'[]'::jsonb) into result from claimed;
 return result;
end $$;
create function public.finish_analytics_events(p_rows jsonb,p_status text,p_error text) returns void language plpgsql security invoker set search_path='' as $$
begin
 if p_status not in ('pending','sent','failed') then raise exception 'invalid status';end if;
 if jsonb_array_length(p_rows)>25 then raise exception 'invalid batch';end if;
 update public.analytics_outbox o set status=case when p_status='pending' and attempts>=5 then 'failed' else p_status end,error=p_error,lease=null,lease_until=null,next_at=now()+make_interval(secs=>least(3600,power(2,attempts)::integer)),updated_at=now()
 from jsonb_to_recordset(p_rows) as x(id uuid,lease uuid) where o.id=x.id and o.lease=x.lease and o.status='sending';
end $$;
create function public.analytics_status() returns jsonb language sql security invoker set search_path='' as $$
 select jsonb_build_object('counts',(select jsonb_build_object('local',count(*) filter(where status='local'),'pending',count(*) filter(where status='pending'),'sending',count(*) filter(where status='sending'),'sent',count(*) filter(where status='sent'),'failed',count(*) filter(where status='failed')) from public.analytics_outbox),
 'oldestPendingAt',(select min(created_at) from public.analytics_outbox where status in ('pending','sending')),'lastError',(select error from public.analytics_outbox where error is not null order by updated_at desc limit 1));
$$;
create function public.prune_operations() returns void language plpgsql security invoker set search_path='' as $$
begin
 update public.ai_requests r set analysis_id=null,user_id=null where exists(select 1 from public.analyses a where a.id=r.analysis_id and (a.document->>'deletedAt' is not null or (a.document->>'expiresAt')::timestamptz<=now())) or exists(select 1 from public.revoked_accounts a where a.user_id=r.user_id);
 delete from public.ai_requests where started_at<now()-interval '30 days';delete from public.admin_audit where created_at<now()-interval '30 days';delete from public.analytics_outbox where created_at<now()-interval '30 days';delete from public.analytics_sessions where created_at<now()-interval '30 days';
end $$;
revoke all on function public.sync_ai_request_links(),public.unlink_ai_requests(uuid,uuid),public.unlink_deleted_analysis_usage(),public.settle_ai_request(uuid,jsonb),public.admin_list(text,integer,integer,jsonb),public.admin_overview(timestamptz,timestamptz),public.admin_ai_usage(timestamptz,timestamptz),public.enqueue_analytics_event(jsonb,text,jsonb,text),public.claim_analytics_events(),public.finish_analytics_events(jsonb,text,text),public.analytics_status(),public.prune_operations() from public,anon,authenticated;
grant execute on function public.sync_ai_request_links(),public.unlink_ai_requests(uuid,uuid),public.unlink_deleted_analysis_usage(),public.settle_ai_request(uuid,jsonb),public.admin_list(text,integer,integer,jsonb),public.admin_overview(timestamptz,timestamptz),public.admin_ai_usage(timestamptz,timestamptz),public.enqueue_analytics_event(jsonb,text,jsonb,text),public.claim_analytics_events(),public.finish_analytics_events(jsonb,text,text),public.analytics_status(),public.prune_operations() to service_role;

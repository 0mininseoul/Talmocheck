-- Delivery coordination only; jobs, request ledger, events and tombstones retain
-- all business state. Neither browsers nor authenticated end users may call these.
create table public.runtime_semaphore(id boolean primary key default true check(id),token uuid,lease_until timestamptz);
insert into public.runtime_semaphore(id) values(true);
alter table public.runtime_semaphore enable row level security;
revoke all on public.runtime_semaphore from public,anon,authenticated;
grant all on public.runtime_semaphore to service_role;
alter table public.revoked_accounts add column retry_at timestamptz not null default now();
create index storage_transfers_checked_idx on public.storage_transfers(checked_at nulls first);
create index member_profile_media_transfers_checked_idx on public.member_profile_media_transfers(checked_at nulls first);
create index revoked_accounts_retry_idx on public.revoked_accounts(retry_at) where not auth_deleted;
create index jobs_runtime_pending_idx on public.jobs(status,lease_until) where status in ('pending','running');
create index analyses_runtime_expiry_idx on public.analyses((document->>'expiresAt'));
create index analyses_runtime_deleted_idx on public.analyses((document->>'deletedAt')) where document->>'deletedAt' is not null;
create function public.runtime_acquire(p_token uuid) returns boolean language plpgsql security invoker set search_path='' as $$
begin
 update public.runtime_semaphore set token=p_token,lease_until=now()+interval '310 seconds' where id and (lease_until is null or lease_until<=now());
 return found;
end $$;
create function public.runtime_release(p_token uuid) returns void language sql security invoker set search_path='' as $$
 update public.runtime_semaphore set token=null,lease_until=null where id and token=p_token;
$$;
create function public.runtime_due_transfers() returns setof public.storage_transfers language sql security invoker set search_path='' as $$
 select * from public.storage_transfers where
 (cleanup_requested and (checked_at is null or checked_at<=now()-interval '1 hour')) or
 (not cleanup_requested and (checked_at is null or checked_at<=now()-interval '1 day'))
 order by checked_at nulls first,path limit 10;
$$;
create function public.runtime_due_profile_media_transfers() returns setof public.member_profile_media_transfers language sql security invoker set search_path='' as $$
 select * from public.member_profile_media_transfers where
 ((cleanup_requested or state in ('committed','restore_pending','restored','discarded','deletion')) and (checked_at is null or checked_at<=now()-interval '1 hour')) or
 (not cleanup_requested and state not in ('committed','restore_pending','restored','discarded','deletion') and created_at<=now()-interval '5 minutes')
 order by checked_at nulls first,path limit 10;
$$;
create function public.runtime_prune() returns void language plpgsql security invoker set search_path='' as $$
begin
 update public.ai_requests set analysis_id=null,user_id=null where id in
 (select r.id from public.ai_requests r where exists(select 1 from public.analyses a where a.id=r.analysis_id and (a.document->>'deletedAt' is not null or a.document->>'expiresAt'<=to_char(now() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))) or exists(select 1 from public.revoked_accounts a where a.user_id=r.user_id) limit 100);
 delete from public.ai_requests where id in(select id from public.ai_requests where started_at<now()-interval '30 days' limit 100);
 delete from public.admin_audit where id in(select id from public.admin_audit where created_at<now()-interval '30 days' limit 100);
 delete from public.analytics_outbox where id in(select id from public.analytics_outbox where created_at<now()-interval '30 days' limit 100);
 delete from public.analytics_sessions where session_key in(select session_key from public.analytics_sessions where created_at<now()-interval '30 days' limit 100);
 delete from public.events where event_id in(select event_id from public.events where created_at<now()-interval '30 days' limit 100);
 delete from public.daily_counters where (day,key) in(select day,key from public.daily_counters where day<(now() at time zone 'UTC')::date-2 limit 100);
 delete from public.guests where token_hash in(select token_hash from public.guests where last_seen<now()-interval '30 days' limit 100);
 delete from public.shares where token in(select token from public.shares where expires_at<=now() limit 100);
end $$;
create function public.runtime_next_work(p_analytics boolean default true) returns jsonb language sql security invoker set search_path='' as $$
 with work(at) as (
 select case when status='pending' then now() else coalesce(lease_until,now()) end from public.jobs where status in ('pending','running')
 union all select case when status='sending' then greatest(next_at,coalesce(lease_until,now())) else next_at end from public.analytics_outbox where p_analytics and status in ('pending','sending')
 union all select now() where exists(select 1 from public.analyses where document->>'deletedAt' is not null or document->>'expiresAt'<=to_char(now() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
 union all select retry_at from public.revoked_accounts where not auth_deleted
 union all select coalesce(checked_at+interval '1 hour',now()) from public.storage_transfers where cleanup_requested
 union all select now() where exists(select 1 from public.runtime_due_transfers())
 union all select case when cleanup_requested or state in ('committed','restore_pending','restored','discarded','deletion') then coalesce(checked_at+interval '1 hour',now()) else created_at+interval '5 minutes' end from public.member_profile_media_transfers
 union all select now() where exists(select 1 from public.runtime_due_profile_media_transfers())
 union all select now() where exists(select 1 from public.ai_requests where started_at<now()-interval '30 days')
 or exists(select 1 from public.ai_requests r where exists(select 1 from public.analyses a where a.id=r.analysis_id and (a.document->>'deletedAt' is not null or a.document->>'expiresAt'<=to_char(now() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))) or exists(select 1 from public.revoked_accounts a where a.user_id=r.user_id))
 or exists(select 1 from public.admin_audit where created_at<now()-interval '30 days')
 or exists(select 1 from public.analytics_outbox where created_at<now()-interval '30 days')
 or exists(select 1 from public.analytics_sessions where created_at<now()-interval '30 days')
 or exists(select 1 from public.events where created_at<now()-interval '30 days')
 or exists(select 1 from public.guests where last_seen<now()-interval '30 days')
 or exists(select 1 from public.daily_counters where day<(now() at time zone 'UTC')::date-2)
 or exists(select 1 from public.shares where expires_at<=now())
 ) select jsonb_build_object('delaySeconds',case when min(at) is null then null else greatest(0,ceil(extract(epoch from min(at)-now()))) end,'paid',exists(select 1 from public.jobs where status in ('pending','running'))) from work;
$$;
revoke all on function public.runtime_acquire(uuid),public.runtime_release(uuid),public.runtime_due_transfers(),public.runtime_due_profile_media_transfers(),public.runtime_prune(),public.runtime_next_work(boolean) from public,anon,authenticated;
grant execute on function public.runtime_acquire(uuid),public.runtime_release(uuid),public.runtime_due_transfers(),public.runtime_due_profile_media_transfers(),public.runtime_prune(),public.runtime_next_work(boolean) to service_role;

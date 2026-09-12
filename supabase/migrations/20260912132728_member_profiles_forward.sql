-- Member PII is server-only and deliberately separate from analysis documents,
-- operational events, AI request ledgers, and aggregate reporting.
create table public.member_profiles (
 user_id uuid primary key references auth.users(id) on delete cascade,
 document jsonb not null check(
  jsonb_typeof(document)='object' and
  document-array['nickname','email','name','gender','birthyear','phoneNumber','profileImageSource','termsAccepted','privacyAccepted','termsVersion','privacyVersion']='{}'::jsonb and
  (completed_at is null or (
   document->>'termsAccepted'='true' and document->>'privacyAccepted'='true' and
   document->>'termsVersion'~'^\d{4}-\d{2}-\d{2}$' and document->>'privacyVersion'~'^\d{4}-\d{2}-\d{2}$'
  )) and
  octet_length(document::text)<=4096
 ),
 completed_at timestamptz,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);

-- Profile media has no analysis expiry. The stable path is constrained to its
-- owning Auth user and the existing bucket remains private.
create table public.member_profile_media (
 user_id uuid primary key references public.member_profiles(user_id) on delete cascade,
 path text not null unique,
 width integer not null check(width between 1 and 512),
 height integer not null check(height between 1 and 512),
 byte_size integer not null check(byte_size between 1 and 524288),
 mime_type text not null check(mime_type='image/webp'),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 check(path='profiles/'||user_id::text||'/avatar.webp')
);

-- This ledger intentionally has no cascading FK. It retains deletion and
-- ambiguous-upload tombstones after profile/Auth rows disappear so cleanup can
-- keep retrying physical Storage removal.
create table public.member_profile_media_transfers (
 path text primary key,
 user_id uuid not null,
 stable_path text not null,
 backup_path text,
 state text not null default 'pending' check(state in ('pending','staged','backed_up','overwritten','committed','restore_pending','restored','discarded','deletion','deleted')),
 previous_document jsonb,
 next_document jsonb,
 cleanup_requested boolean not null default false,
 created_at timestamptz not null default now(),
 checked_at timestamptz,
 check(
  path='profiles/'||user_id::text||'/avatar.webp' or
  path ~ ('^profiles/'||user_id::text||'/staging/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.webp$')
 ),
 check(stable_path='profiles/'||user_id::text||'/avatar.webp'),
 check(backup_path is null or backup_path ~ ('^profiles/'||user_id::text||'/backup/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.webp$')),
 check(previous_document is null or jsonb_typeof(previous_document)='object'),
 check(next_document is null or jsonb_typeof(next_document)='object')
);
create unique index member_profile_media_transfer_active_user_idx on public.member_profile_media_transfers(user_id);
create index member_profile_media_transfer_cleanup_idx on public.member_profile_media_transfers(cleanup_requested,checked_at nulls first);

-- Browser cookies carry only this high-entropy identifier. The service role
-- atomically removes the row before any OAuth code exchange, so a copied or
-- uncleared callback cookie cannot be replayed.
create table public.oauth_intents (
 id text primary key check(id~'^[A-Za-z0-9_-]{43}$'),
 provider text not null check(provider in ('google','kakao')),
 next_path text not null check(octet_length(next_path)<=2048 and (next_path='/' or next_path~'^/[^/]') and next_path!~E'[\\\\\r\n]'),
 guest_hash text not null check(guest_hash~'^[0-9a-f]{64}$'),
 created_at timestamptz not null default now(),
 expires_at timestamptz not null default now()+interval '10 minutes',
 check(expires_at>created_at and expires_at<=created_at+interval '10 minutes')
);
create index oauth_intents_expires_idx on public.oauth_intents(expires_at);
alter table public.oauth_intents enable row level security;
revoke all on public.oauth_intents from public,anon,authenticated;
grant all on public.oauth_intents to service_role;

do $$ declare table_name text;begin
 foreach table_name in array array['member_profiles','member_profile_media','member_profile_media_transfers'] loop
  execute format('alter table public.%I enable row level security',table_name);
  execute format('revoke all on public.%I from public,anon,authenticated',table_name);
  execute format('grant all on public.%I to service_role',table_name);
 end loop;
end $$;

update storage.buckets set public=false where id='analysis-private';

create function public.create_oauth_intent(p_id text,p_provider text,p_next text,p_guest_hash text) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare created public.oauth_intents;
begin
 delete from public.oauth_intents where expires_at<=now();
 insert into public.oauth_intents(id,provider,next_path,guest_hash,expires_at)
 values(p_id,p_provider,p_next,p_guest_hash,now()+interval '10 minutes') returning * into created;
 return jsonb_build_object('id',created.id,'provider',created.provider,'next',created.next_path,'guestHash',created.guest_hash,'createdAt',created.created_at,'expiresAt',created.expires_at);
end $$;

create function public.consume_oauth_intent(p_id text,p_guest_hash text) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare consumed public.oauth_intents;
begin
 delete from public.oauth_intents where id=p_id and guest_hash=p_guest_hash returning * into consumed;
 if not found or consumed.expires_at<=now() then return null;end if;
 return jsonb_build_object('id',consumed.id,'provider',consumed.provider,'next',consumed.next_path,'guestHash',consumed.guest_hash,'createdAt',consumed.created_at,'expiresAt',consumed.expires_at);
end $$;

create function public.prune_oauth_intents() returns bigint
language plpgsql security invoker set search_path='' as $$
declare removed bigint;
begin
 delete from public.oauth_intents where expires_at<=now();
 get diagnostics removed=row_count;
 return removed;
end $$;

revoke all on function public.create_oauth_intent(text,text,text,text) from public,anon,authenticated;
revoke all on function public.consume_oauth_intent(text,text) from public,anon,authenticated;
revoke all on function public.prune_oauth_intents() from public,anon,authenticated;
grant execute on function public.create_oauth_intent(text,text,text,text) to service_role;
grant execute on function public.consume_oauth_intent(text,text) to service_role;
grant execute on function public.prune_oauth_intents() to service_role;

create function public.create_analysis(p_id uuid,p_document jsonb,p_user uuid) returns void
language plpgsql security invoker set search_path='' as $$
begin
 if p_user is not null then
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user::text,0));
  if exists(select 1 from public.revoked_accounts where user_id=p_user) then raise exception 'account revoked';end if;
 end if;
 if jsonb_typeof(p_document)<>'object' or p_document->>'id' is distinct from p_id::text or p_document->>'revision' is distinct from '0' then raise exception 'invalid analysis document';end if;
 if p_user is not null and (p_document->>'userId' is distinct from p_user::text or p_document->'guestHash' is distinct from 'null'::jsonb) then raise exception 'invalid analysis owner';end if;
 if p_user is null and (p_document->>'userId' is not null or (p_document->>'guestHash' is not null and p_document->>'guestHash'!~'^[0-9a-f]{64}$')) then raise exception 'invalid analysis owner';end if;
 insert into public.analyses(id,document,revision) values(p_id,p_document,0);
end $$;
revoke all on function public.create_analysis(uuid,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.create_analysis(uuid,jsonb,uuid) to service_role;

create or replace function public.claim_guest(p_hash text,p_user uuid) returns void
language plpgsql security invoker set search_path='' as $$
begin
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user::text,0));
 if exists(select 1 from public.revoked_accounts where user_id=p_user) then raise exception 'account revoked';end if;
 update public.analyses set revision=revision+1,document=jsonb_set(jsonb_set(jsonb_set(document,'{userId}',to_jsonb(p_user::text)),'{guestHash}','null'),'{revision}',to_jsonb(revision+1)) where document->>'guestHash'=p_hash and document->>'userId' is null and document->>'deletedAt' is null and (document->>'expiresAt')::timestamptz>now();
end $$;
revoke all on function public.claim_guest(text,uuid) from public,anon,authenticated;
grant execute on function public.claim_guest(text,uuid) to service_role;

create function public.get_member_profile(p_user uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
 select case when p.user_id is null then null else jsonb_build_object(
  'document',p.document,
  'completedAt',p.completed_at,
  'createdAt',p.created_at,
  'updatedAt',p.updated_at,
  'photo',case when m.user_id is null then null else jsonb_build_object(
   'path',m.path,'mime',m.mime_type,'width',m.width,'height',m.height,
   'bytes',m.byte_size,'updatedAt',m.updated_at
  ) end
 ) end
 from (select 1) seed
 left join public.member_profiles p on p.user_id=p_user
 left join public.member_profile_media m on m.user_id=p_user
$$;

create function public.save_member_profile(p_user uuid,p_document jsonb,p_completed_at timestamptz) returns jsonb
language plpgsql security invoker set search_path='' as $$
begin
 if jsonb_typeof(p_document)<>'object' then raise exception 'profile document must be an object';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user::text,0));
 if exists(select 1 from public.revoked_accounts where user_id=p_user) then raise exception 'account revoked';end if;
 insert into public.member_profiles(user_id,document,completed_at)
 values(p_user,p_document,p_completed_at)
 on conflict(user_id) do update set
  document=case when public.member_profiles.completed_at is not null then
   excluded.document||jsonb_build_object(
    'termsVersion',public.member_profiles.document->>'termsVersion',
    'privacyVersion',public.member_profiles.document->>'privacyVersion'
   ) else excluded.document end,
  completed_at=coalesce(public.member_profiles.completed_at,excluded.completed_at),
  updated_at=now();
 return public.get_member_profile(p_user);
end $$;

create function public.admin_get_member_profile(p_user uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
 select public.get_member_profile(p_user)
$$;

-- Metadata and transfer state commit in the same transaction. A process that
-- disappears before this RPC leaves the old metadata plus a durable backup.
create function public.commit_member_profile_photo(p_path text) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare transfer public.member_profile_media_transfers;photo jsonb;committed_at timestamptz:=now();
begin
 select * into transfer from public.member_profile_media_transfers where path=p_path for update;
 if not found or transfer.state<>'overwritten' or transfer.cleanup_requested or transfer.next_document is null then raise exception 'profile replacement unavailable';end if;
 if exists(select 1 from public.revoked_accounts where user_id=transfer.user_id) or not exists(select 1 from public.member_profiles where user_id=transfer.user_id) then raise exception 'account unavailable';end if;
 photo:=transfer.next_document;
 if photo->>'path'<>transfer.stable_path or photo->>'mime'<>'image/webp' then raise exception 'invalid profile media metadata';end if;
 insert into public.member_profile_media(user_id,path,width,height,byte_size,mime_type,updated_at)
 values(transfer.user_id,transfer.stable_path,(photo->>'width')::integer,(photo->>'height')::integer,(photo->>'bytes')::integer,'image/webp',committed_at)
 on conflict(user_id) do update set path=excluded.path,width=excluded.width,height=excluded.height,byte_size=excluded.byte_size,mime_type=excluded.mime_type,updated_at=excluded.updated_at;
 update public.member_profile_media_transfers set state='committed',checked_at=committed_at where path=p_path;
 return jsonb_set(photo,'{updatedAt}',to_jsonb(committed_at));
end $$;

create function public.delete_member_profile(p_user uuid) returns text[]
language plpgsql security invoker set search_path='' as $$
declare paths text[];
begin
 select coalesce(array_agg(path order by path),array[]::text[]) into paths
 from public.member_profile_media where user_id=p_user;
 update public.member_profile_media_transfers set state='deletion',cleanup_requested=true,checked_at=now() where user_id=p_user;
 if not found then
  insert into public.member_profile_media_transfers(path,user_id,stable_path,state,cleanup_requested,checked_at)
  values('profiles/'||p_user::text||'/avatar.webp',p_user,'profiles/'||p_user::text||'/avatar.webp','deletion',true,now());
 end if;
 delete from public.member_profile_media where user_id=p_user;
 delete from public.member_profiles where user_id=p_user;
 return paths;
end $$;

create or replace function public.block_account(p_user uuid) returns void
language plpgsql security invoker set search_path='' as $$
begin
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user::text,0));
 insert into public.revoked_accounts(user_id) values(p_user) on conflict do nothing;
 update public.analyses set revision=revision+1,document=jsonb_set(jsonb_set(document,'{deletedAt}',to_jsonb(now()::text)),'{revision}',to_jsonb(revision+1)) where document->>'userId'=p_user::text;
 perform public.delete_member_profile(p_user);
end $$;

revoke all on function public.get_member_profile(uuid),public.save_member_profile(uuid,jsonb,timestamptz),public.admin_get_member_profile(uuid),public.commit_member_profile_photo(text),public.delete_member_profile(uuid) from public,anon,authenticated;
grant execute on function public.get_member_profile(uuid),public.save_member_profile(uuid,jsonb,timestamptz),public.admin_get_member_profile(uuid),public.commit_member_profile_photo(text),public.delete_member_profile(uuid) to service_role;
revoke all on function public.block_account(uuid) from public,anon,authenticated;
grant execute on function public.block_account(uuid) to service_role;

-- Extend the already-applied bounded runtime scheduler with profile-media work.
create index member_profile_media_transfers_checked_idx on public.member_profile_media_transfers(checked_at nulls first);
create function public.runtime_due_profile_media_transfers() returns setof public.member_profile_media_transfers language sql security invoker set search_path='' as $$
 select * from public.member_profile_media_transfers where
 ((cleanup_requested or state in ('committed','restore_pending','restored','discarded','deletion','deleted')) and (checked_at is null or checked_at<=now()-interval '1 hour')) or
 (not cleanup_requested and state not in ('committed','restore_pending','restored','discarded','deletion','deleted') and created_at<=now()-interval '5 minutes')
 order by checked_at nulls first,path limit 10;
$$;
create or replace function public.runtime_next_work(p_analytics boolean default true) returns jsonb language sql security invoker set search_path='' as $$
 with work(at) as (
 select case when status='pending' then now() else coalesce(lease_until,now()) end from public.jobs where status in ('pending','running')
 union all select case when status='sending' then greatest(next_at,coalesce(lease_until,now())) else next_at end from public.analytics_outbox where p_analytics and status in ('pending','sending')
 union all select now() where exists(select 1 from public.analyses where document->>'deletedAt' is not null or document->>'expiresAt'<=to_char(now() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
 union all select retry_at from public.revoked_accounts where not auth_deleted
 union all select coalesce(checked_at+interval '1 hour',now()) from public.storage_transfers where cleanup_requested
 union all select now() where exists(select 1 from public.runtime_due_transfers())
 union all select case when cleanup_requested or state in ('committed','restore_pending','restored','discarded','deletion','deleted') then coalesce(checked_at+interval '1 hour',now()) else created_at+interval '5 minutes' end from public.member_profile_media_transfers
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
revoke all on function public.runtime_due_profile_media_transfers() from public,anon,authenticated;
grant execute on function public.runtime_due_profile_media_transfers() to service_role;

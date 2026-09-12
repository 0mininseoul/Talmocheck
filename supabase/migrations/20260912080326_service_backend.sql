-- Server-only application data. Apply to a newly configured Supabase project.
create table public.guests(token_hash text primary key, last_seen timestamptz not null default now());
create table public.analyses(id uuid primary key, document jsonb not null, revision integer not null default 0, created_at timestamptz not null default now());
create table public.photos(path text primary key, analysis_id uuid not null references public.analyses(id) on delete cascade, expires_at timestamptz not null, created_at timestamptz not null default now());
create index photos_analysis_idx on public.photos(analysis_id);
create table public.answers(analysis_id uuid primary key references public.analyses(id) on delete cascade, version integer not null, document jsonb not null);
create table public.reports(analysis_id uuid primary key references public.analyses(id) on delete cascade, document jsonb not null);
create table public.jobs(id uuid primary key default gen_random_uuid(), analysis_id uuid not null references public.analyses(id) on delete cascade, kind text not null check(kind in ('analysis','character')), version text not null, status text not null default 'pending' check(status in ('pending','running','done','failed','cancelled')), attempts integer not null default 0, lease_token uuid, lease_until timestamptz, created_at timestamptz not null default now(), unique(analysis_id,kind,version));
create index jobs_pending_idx on public.jobs(status,created_at);
create table public.shares(token text primary key, analysis_id uuid not null references public.analyses(id) on delete cascade, expires_at timestamptz not null, document jsonb not null);
create table public.events(event_id uuid primary key,name text not null,analysis_id uuid references public.analyses(id) on delete set null,created_at timestamptz not null default now());
create table public.daily_counters(day date not null,key text not null,count integer not null default 0,primary key(day,key));
create table public.revoked_accounts(user_id uuid primary key,auth_deleted boolean not null default false,created_at timestamptz not null default now());
create index analysis_user_idx on public.analyses((document->>'userId'));
create index analysis_guest_idx on public.analyses((document->>'guestHash'));
do $$ declare t text; begin foreach t in array array['guests','analyses','photos','answers','reports','jobs','shares','events','daily_counters','revoked_accounts'] loop execute format('alter table public.%I enable row level security',t);execute format('revoke all on public.%I from anon, authenticated, public',t);execute format('grant all on public.%I to service_role',t);end loop;end $$;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values('analysis-private','analysis-private',false,1048576,array['image/webp']) on conflict(id) do update set public=false,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;

create function public.save_analysis(p_id uuid,p_revision integer,p_document jsonb,p_jobs jsonb,p_job_id uuid,p_lease uuid,p_retry boolean) returns boolean language plpgsql security invoker set search_path='' as $$
declare old_doc jsonb; j public.jobs; item jsonb; expected text;
begin
 select document into old_doc from public.analyses where id=p_id and revision=p_revision for update;
 if not found then return false;end if;
 if p_job_id is not null then
  select * into j from public.jobs where id=p_job_id for update;
  expected:=case when j.kind='analysis' then old_doc->>'generation' else (old_doc->>'generation')||'.'||(old_doc->>'answerVersion')||'.'||coalesce(old_doc->>'characterAttempt','0') end;
  if j.id is null or j.analysis_id<>p_id or j.status<>'running' or j.lease_token<>p_lease or j.lease_until<=now() or j.version<>expected or old_doc->>'deletedAt' is not null or (old_doc->>'expiresAt')::timestamptz<=now() then return false;end if;
  update public.jobs set status=case when p_retry then 'pending' else 'done' end,lease_token=null,lease_until=null where id=p_job_id;
 end if;
 update public.analyses set document=p_document,revision=p_revision+1 where id=p_id;
 if p_document->'answers' is not null and p_document->'answers'<>'null'::jsonb then insert into public.answers values(p_id,(p_document->>'answerVersion')::integer,p_document->'answers') on conflict(analysis_id) do update set version=excluded.version,document=excluded.document;end if;
 if p_document->'report' is not null and p_document->'report'<>'null'::jsonb then insert into public.reports values(p_id,p_document->'report') on conflict(analysis_id) do update set document=excluded.document;else delete from public.reports where analysis_id=p_id;end if;
 for item in select * from jsonb_array_elements(p_jobs) loop insert into public.jobs(analysis_id,kind,version) values(p_id,item->>'kind',item->>'version') on conflict(analysis_id,kind,version) do nothing;end loop;
 return true;
end $$;

create function public.consume_limits(p_keys text[],p_limit integer) returns boolean language plpgsql security invoker set search_path='' as $$
declare k text; n integer;begin
 -- Consistent ordering prevents counter lock deadlocks; transaction rolls back no partial increments.
 for k in select distinct unnest(p_keys) order by 1 loop
  insert into public.daily_counters(day,key,count) values((now() at time zone 'UTC')::date,k,0) on conflict do nothing;
  select count into n from public.daily_counters where day=(now() at time zone 'UTC')::date and key=k for update;
  if n>=p_limit then return false;end if;
 end loop;
 update public.daily_counters set count=count+1 where day=(now() at time zone 'UTC')::date and key=any(p_keys);
 return true;end $$;

create function public.claim_job() returns jsonb language plpgsql security invoker set search_path='' as $$
declare j public.jobs; a jsonb; expected text;begin
 -- Abandoned character calls are ambiguous paid requests and must never auto-retry.
 for j in select * from public.jobs where status in ('pending','running') order by created_at for update skip locked loop
  select document into a from public.analyses where id=j.analysis_id;
  expected:=case when j.kind='analysis' then a->>'generation' else (a->>'generation')||'.'||(a->>'answerVersion')||'.'||coalesce(a->>'characterAttempt','0') end;
  if a is null or a->>'deletedAt' is not null or (a->>'expiresAt')::timestamptz<=now() or j.version<>expected then update public.jobs set status='cancelled' where id=j.id;continue;end if;
  if j.status='running' and j.lease_until>now() then continue;end if;
  if j.status='running' and (j.kind='character' or j.attempts>=2) then
   update public.jobs set status='failed' where id=j.id;
   if j.kind='character' then a:=jsonb_set(a,'{report,character,status}','"failed"');else a:=jsonb_set(a,'{status}','"failed"');end if;
   update public.analyses set revision=revision+1,document=jsonb_set(a,'{revision}',to_jsonb(revision+1)) where id=j.analysis_id and revision=(a->>'revision')::integer;
   update public.reports r set document=x.document->'report' from public.analyses x where x.id=j.analysis_id and r.analysis_id=x.id and x.document->'report' is not null;
   continue;
  end if;
  update public.jobs set status='running',attempts=attempts+1,lease_token=gen_random_uuid(),lease_until=now()+interval '4 minutes' where id=j.id returning * into j;
  return to_jsonb(j);
 end loop;return null;end $$;

create function public.claim_guest(p_hash text,p_user uuid) returns void language plpgsql security invoker set search_path='' as $$
begin
 if exists(select 1 from public.revoked_accounts where user_id=p_user) then raise exception 'account revoked';end if;
 update public.analyses set revision=revision+1,document=jsonb_set(jsonb_set(jsonb_set(document,'{userId}',to_jsonb(p_user::text)),'{guestHash}','null'),'{revision}',to_jsonb(revision+1)) where document->>'guestHash'=p_hash and document->>'userId' is null and document->>'deletedAt' is null and (document->>'expiresAt')::timestamptz>now();
end $$;
create function public.block_account(p_user uuid) returns void language plpgsql security invoker set search_path='' as $$ begin
 insert into public.revoked_accounts(user_id) values(p_user) on conflict do nothing;
 update public.analyses set revision=revision+1,document=jsonb_set(jsonb_set(document,'{deletedAt}',to_jsonb(now()::text)),'{revision}',to_jsonb(revision+1)) where document->>'userId'=p_user::text;
end $$;
create function public.prune_metadata() returns void language plpgsql security invoker set search_path='' as $$ begin
 delete from public.events where created_at<now()-interval '30 days';delete from public.daily_counters where day<(now() at time zone 'UTC')::date-2;delete from public.guests where last_seen<now()-interval '30 days';delete from public.shares where expires_at<=now();
end $$;
revoke all on function public.save_analysis(uuid,integer,jsonb,jsonb,uuid,uuid,boolean), public.consume_limits(text[],integer), public.claim_job(), public.claim_guest(text,uuid), public.block_account(uuid), public.prune_metadata() from public,anon,authenticated;
grant execute on function public.save_analysis(uuid,integer,jsonb,jsonb,uuid,uuid,boolean), public.consume_limits(text[],integer), public.claim_job(), public.claim_guest(text,uuid), public.block_account(uuid), public.prune_metadata() to service_role;

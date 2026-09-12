-- Independent durable upload ledger: it deliberately has no cascading analysis FK.
-- Pending/ambiguous upload tombstones survive analysis deletion and are reconciled
-- until the request is known to have settled; an in-flight upload can finish late.
create table public.storage_transfers (
 path text primary key, analysis_id uuid not null, expires_at timestamptz not null,
 state text not null default 'pending' check(state in ('pending','settled')),
 cleanup_requested boolean not null default false,
 created_at timestamptz not null default now(), checked_at timestamptz
);
create index storage_transfers_analysis_idx on public.storage_transfers(analysis_id);
alter table public.storage_transfers enable row level security;
revoke all on public.storage_transfers from public,anon,authenticated;
grant all on public.storage_transfers to service_role;

create or replace function public.claim_job() returns jsonb language plpgsql security invoker set search_path='' as $$
declare candidate record; j public.jobs; a jsonb; expected text;
begin
 -- The aggregate is always locked BEFORE its job, matching save_analysis.
 -- Read candidates without locking, then refresh both rows under their locks.
 for candidate in select id,analysis_id from public.jobs where status in ('pending','running') order by created_at loop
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

alter table public.shares add column audience text not null default 'guest' check(audience in ('guest','full'));
delete from public.shares s using public.shares newer where s.analysis_id=newer.analysis_id and s.audience=newer.audience and s.token<newer.token;
alter table public.shares add constraint shares_one_per_audience unique(analysis_id,audience);
create function public.save_share(p_document jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$
declare a jsonb; existing public.shares; aid uuid:=(p_document->>'analysisId')::uuid; audience_value text:=p_document->>'audience';
begin
 select document into a from public.analyses where id=aid for update;
 if not found or a->>'deletedAt' is not null or (a->>'expiresAt')::timestamptz<=now() then raise exception 'analysis unavailable';end if;
 select * into existing from public.shares where analysis_id=aid and audience=audience_value;
 if found and existing.document->>'title'=p_document->>'title' and existing.document->>'description'=p_document->>'description' and existing.document->>'expiresAt'=p_document->>'expiresAt' then return existing.document;end if;
 delete from public.shares where analysis_id=aid and audience=audience_value;
 insert into public.shares(token,analysis_id,expires_at,document,audience) values(p_document->>'token',aid,(p_document->>'expiresAt')::timestamptz,p_document,audience_value);
 return p_document;
end $$;
revoke all on function public.claim_job(),public.save_share(jsonb) from public,anon,authenticated;
grant execute on function public.claim_job(),public.save_share(jsonb) to service_role;

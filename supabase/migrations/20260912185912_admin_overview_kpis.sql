-- Durable operational totals contain no account, photo, questionnaire or report
-- association. Visitor observations retain only the existing browser HMAC + day.
-- Coverage begins at the earliest retained source: deleted history is not invented.
lock table public.analyses,public.member_profiles,public.analytics_outbox in share row exclusive mode;
create table public.admin_kpi_daily(day date not null,metric text not null check(metric in ('analysis','signup','share')),environment text not null default '',value bigint not null default 0,primary key(day,metric,environment));
create table public.admin_kpi_visitors(day date not null,browser_hash text not null,environment text not null,primary key(day,browser_hash,environment));
create table public.admin_kpi_share_receipts(event_hash text primary key);
create table public.admin_kpi_coverage(singleton boolean primary key default true check(singleton),started_at timestamptz not null,backfilled_at timestamptz not null default now());
insert into public.admin_kpi_coverage(singleton,started_at) select true,least(now(),coalesce((select min(created_at) from public.analyses),now()),coalesce((select min(completed_at) from public.member_profiles),now()),coalesce((select min(created_at) from public.analytics_outbox),now()));
do $$ declare t text;begin foreach t in array array['admin_kpi_daily','admin_kpi_visitors','admin_kpi_share_receipts','admin_kpi_coverage'] loop execute format('alter table public.%I enable row level security',t);execute format('revoke all on public.%I from public,anon,authenticated',t);execute format('grant all on public.%I to service_role',t);end loop;end $$;
insert into public.admin_kpi_daily(day,metric,value) select (created_at at time zone 'Asia/Seoul')::date,'analysis',count(*) from public.analyses group by 1;
insert into public.admin_kpi_daily(day,metric,value) select (completed_at at time zone 'Asia/Seoul')::date,'signup',count(*) from public.member_profiles where completed_at is not null group by 1;
insert into public.admin_kpi_visitors(day,browser_hash,environment)
 select distinct (created_at at time zone 'Asia/Seoul')::date,payload->>'device_id',coalesce(payload->'event_properties'->>'environment','unknown') from public.analytics_outbox where payload->>'event_type'='landing_view' and payload->>'device_id'~'^[a-f0-9]{64}$';
insert into public.admin_kpi_share_receipts(event_hash) select encode(sha256(convert_to(id::text,'UTF8')),'hex') from public.analytics_outbox where payload->>'event_type'='share_attempted';
insert into public.admin_kpi_daily(day,metric,environment,value) select (created_at at time zone 'Asia/Seoul')::date,'share',coalesce(payload->'event_properties'->>'environment','unknown'),count(*) from public.analytics_outbox where payload->>'event_type'='share_attempted' group by 1,3;
create function public.capture_admin_kpi() returns trigger language plpgsql security invoker set search_path='' as $$
declare metric_name text;at_time timestamptz;env_name text:='';inserted integer;
begin
 if tg_table_name='analyses' then metric_name:='analysis';at_time:=new.created_at;
 elsif tg_table_name='member_profiles' then
  if new.completed_at is null then return new;end if;
  if tg_op='UPDATE' then if old.completed_at is not null then return new;end if;end if;
  metric_name:='signup';at_time:=new.completed_at;
 else
  at_time:=new.created_at;env_name:=coalesce(new.payload->'event_properties'->>'environment','unknown');
  if new.payload->>'event_type'='landing_view' then
   if new.payload->>'device_id'~'^[a-f0-9]{64}$' then insert into public.admin_kpi_visitors values((at_time at time zone 'Asia/Seoul')::date,new.payload->>'device_id',env_name) on conflict do nothing;end if;
   return new;
  elsif new.payload->>'event_type'='share_attempted' then
   insert into public.admin_kpi_share_receipts values(encode(sha256(convert_to(new.id::text,'UTF8')),'hex')) on conflict do nothing;
   get diagnostics inserted=row_count;if inserted=0 then return new;end if;
   metric_name:='share';
  else return new;end if;
 end if;
 insert into public.admin_kpi_daily(day,metric,environment,value) values((at_time at time zone 'Asia/Seoul')::date,metric_name,env_name,1)
 on conflict(day,metric,environment) do update set value=public.admin_kpi_daily.value+1;
 return new;
end $$;
create trigger capture_admin_analysis after insert on public.analyses for each row execute function public.capture_admin_kpi();
create trigger capture_admin_signup after insert or update of completed_at on public.member_profiles for each row execute function public.capture_admin_kpi();
create trigger capture_admin_visit_share after insert on public.analytics_outbox for each row execute function public.capture_admin_kpi();
create function public.admin_overview_kpis(p_from timestamptz,p_to timestamptz,p_environment text)
returns jsonb language sql security invoker set search_path='' as $$
 with daily as (select * from public.admin_kpi_daily where day between (p_from at time zone 'Asia/Seoul')::date and (p_to at time zone 'Asia/Seoul')::date)
 select jsonb_build_object(
  'visitors',(select count(distinct browser_hash) from public.admin_kpi_visitors where day between (p_from at time zone 'Asia/Seoul')::date and (p_to at time zone 'Asia/Seoul')::date and environment=p_environment),
  'signups',(select coalesce(sum(value),0) from daily where metric='signup'),
  'analysisCount',(select coalesce(sum(value),0) from daily where metric='analysis'),
  'shares',(select coalesce(sum(value),0) from daily where metric='share' and environment=p_environment),
  'scope',jsonb_build_object('visitor','unique-browser','shares','share_attempted','cumulative','since-coverage-start','coverageFrom',(select started_at from public.admin_kpi_coverage),'environment',p_environment)
 );
$$;
revoke all on function public.capture_admin_kpi(),public.admin_overview_kpis(timestamptz,timestamptz,text) from public,anon,authenticated;
grant execute on function public.capture_admin_kpi(),public.admin_overview_kpis(timestamptz,timestamptz,text) to service_role;

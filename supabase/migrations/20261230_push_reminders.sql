-- Phone notifications: which phones to notify, what was already sent, and the
-- keys that sign each notification. A job runs every minute and calls the
-- send-reminders function, but only while at least one phone is signed up.
create extension if not exists pg_cron;
create extension if not exists pg_net;

create table public.push_subscriptions (
  endpoint text primary key check (endpoint like 'https://%'),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  keys jsonb not null,
  tz text not null default 'Asia/Kolkata',
  created_at timestamptz not null default now()
);
create index push_subscriptions_user on public.push_subscriptions (user_id);
alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from anon, authenticated;
grant select, insert, update, delete on public.push_subscriptions to authenticated, service_role;
create policy "Own phones only"
  on public.push_subscriptions for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- One row per notification sent, so none is sent twice. Server only.
create table public.push_sent (
  user_id uuid not null references auth.users(id) on delete cascade,
  tag text not null,
  sent_at timestamptz not null default now(),
  primary key (user_id, tag)
);
alter table public.push_sent enable row level security;
revoke all on public.push_sent from anon, authenticated;
grant select, insert, delete on public.push_sent to service_role;

-- Server only. The function fills in the signing keys on its first run.
-- function_url is set by hand after deploying; see README.
create table public.push_config (
  only_row boolean primary key default true check (only_row),
  cron_secret text not null default (gen_random_uuid()::text || gen_random_uuid()::text),
  function_url text,
  public_key text,
  private_key text
);
alter table public.push_config enable row level security;
revoke all on public.push_config from anon, authenticated;
grant select, update on public.push_config to service_role;
insert into public.push_config default values;

-- Only the plans around today, and only for people with a phone signed up.
create function public.push_plans() returns table (user_id uuid, plans jsonb, hard jsonb)
language sql stable security invoker set search_path = '' as $$
  with days as (select to_char(now() + n * interval '1 day', 'YYYY-MM-DD') as day from generate_series(-2, 1) n)
  select u.user_id,
    (select coalesce(jsonb_object_agg(d.day, k.value -> d.day), '{}') from public.kv_store k, days d
      where k.user_id = u.user_id and k.key = 'dailyPlans' and k.value ? d.day),
    (select coalesce(jsonb_agg(p.day), '[]') from public.planner_days p
      where p.user_id = u.user_id and p.day::text in (select day from days) and p.data ->> 'hard' = 'true')
  from (select distinct s.user_id from public.push_subscriptions s) u
$$;
revoke all on function public.push_plans() from public, anon, authenticated;
grant execute on function public.push_plans() to service_role;
grant select on public.kv_store, public.planner_days to service_role;

select cron.schedule('send-reminders', '* * * * *', $$
  select net.http_post(url := function_url, body := '{"action":"due"}'::jsonb, timeout_milliseconds := 20000,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', cron_secret))
  from public.push_config
  where function_url is not null and exists (select 1 from public.push_subscriptions)
$$);
select cron.schedule('tidy-reminders', '17 20 * * *', $$
  delete from public.push_sent where sent_at < now() - interval '3 days';
  delete from cron.job_run_details where end_time < now() - interval '3 days';
$$);

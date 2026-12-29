-- One row per person per day: the daily minimum, hard day and the diary.
-- Separate from kv_store, so the UPSC command center never loads diary text.
create table if not exists public.planner_days (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  day date not null,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (user_id, day)
);

alter table public.planner_days enable row level security;

revoke all on public.planner_days from anon;
grant select, insert, update, delete on public.planner_days to authenticated;

create policy "Own planner days only"
  on public.planner_days for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

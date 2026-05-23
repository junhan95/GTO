-- GTO Trainer Initial Schema

create table if not exists public.user_sessions (
  id            uuid default gen_random_uuid() primary key,
  session_token text unique not null,
  user_level    text not null default 'beginner',
  created_at    timestamptz default now()
);

create table if not exists public.user_results (
  id               uuid default gen_random_uuid() primary key,
  session_token    text not null,
  scenario_id      text not null,
  scenario_type    text not null,
  position         text not null,
  hand             text not null,
  chosen_action    text not null,
  gto_frequency    numeric(4,3) not null,
  ev_loss          numeric(6,2) not null default 0,
  is_optimal       boolean not null,
  grade            text not null,
  created_at       timestamptz default now()
);

create table if not exists public.user_stats (
  session_token   text primary key,
  total_hands     int default 0,
  optimal_count   int default 0,
  total_ev_loss   numeric(10,2) default 0,
  streak_current  int default 0,
  streak_best     int default 0,
  position_stats  jsonb default '{}',
  updated_at      timestamptz default now()
);

-- RLS policies
alter table public.user_sessions enable row level security;
alter table public.user_results enable row level security;
alter table public.user_stats enable row level security;

-- Allow anonymous inserts/selects by session token (no auth required)
create policy "allow_anonymous_sessions" on public.user_sessions
  for all using (true) with check (true);

create policy "allow_anonymous_results" on public.user_results
  for all using (true) with check (true);

create policy "allow_anonymous_stats" on public.user_stats
  for all using (true) with check (true);

-- Indexes
create index if not exists idx_user_results_session on public.user_results(session_token);
create index if not exists idx_user_results_position on public.user_results(position);
create index if not exists idx_user_results_created on public.user_results(created_at desc);

-- Recommendations: implicit feedback signals + richer declared preferences; product tour state.

create table if not exists public.user_signals (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('view','click','save','dismiss','negotiate','purchase','search','like')),
  listing_id uuid references public.listings(id) on delete set null,
  product_key text,
  category text,
  brand text,
  price_cents bigint,
  query text,
  created_at timestamptz not null default now()
);
create index if not exists user_signals_user_time on public.user_signals(user_id, created_at desc);
create index if not exists user_signals_product on public.user_signals(product_key) where product_key is not null;
alter table public.user_signals enable row level security;
revoke all on public.user_signals from anon, authenticated;

alter table public.agent_preferences drop constraint if exists agent_preferences_kind_check;
alter table public.agent_preferences add constraint agent_preferences_kind_check check (kind in
  ('category','brand','condition','interest','negotiation','shipping','location','requirement','spending_range','rejected','delivery','other','goal','liked_product','price_band'));

alter table public.profiles add column if not exists tour_completed_at timestamptz;

-- Searching other marketplaces when nothing here fits, and the agent's talks with sellers and buyers there.

-- Shared results of one search, so the same question isn't asked twice in a row. Holds public listings only.
create table if not exists public.external_search_cache (
  key text primary key,
  results jsonb not null default '[]'::jsonb,
  sources text[] not null default '{}',
  fetched_at timestamptz not null default now()
);
create index if not exists external_search_cache_age on public.external_search_cache(fetched_at);

alter table public.external_offers add column if not exists image_url text;
alter table public.external_offers add column if not exists takes_offers boolean not null default false;

create table if not exists public.external_talks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  side text not null check (side in ('buyer','seller')),
  marketplace text not null,
  mission_id uuid references public.missions(id) on delete set null,
  listing_id uuid references public.listings(id) on delete cascade,
  -- The other side's listing, or the buyer's conversation about ours.
  external_ref text not null,
  -- eBay's id for the offer now on the table.
  offer_ref text,
  title text not null,
  url text,
  image_url text,
  ask_cents bigint not null check (ask_cents > 0),
  shipping_cents bigint,
  -- Confidential: the most to pay, or the least to take, for the item itself.
  limit_cents bigint not null check (limit_cents > 0),
  target_cents bigint not null check (target_cents > 0),
  strategy text not null default 'balanced',
  -- your_turn: a move is written and waits to be sent. sending: going out through an API right now.
  status text not null default 'your_turn' check (status in ('your_turn','sending','waiting','agreed','done','ended')),
  -- automatic: the agent can send through the marketplace's API.
  automatic boolean not null default false,
  round int not null default 0,
  my_last_cents bigint,
  their_last_cents bigint,
  draft jsonb,
  agreed_cents bigint,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, marketplace, side, external_ref)
);
create index if not exists external_talks_user on public.external_talks(user_id, status, updated_at desc);
create index if not exists external_talks_mission on public.external_talks(mission_id) where mission_id is not null;
create index if not exists external_talks_listing on public.external_talks(listing_id) where listing_id is not null;
drop trigger if exists external_talks_touch on public.external_talks;
create trigger external_talks_touch before update on public.external_talks for each row execute function public.touch_updated_at();

create table if not exists public.external_talk_messages (
  id bigint generated always as identity primary key,
  talk_id uuid not null references public.external_talks(id) on delete cascade,
  sender text not null check (sender in ('agent','them')),
  body text not null,
  price_cents bigint,
  created_at timestamptz not null default now()
);
create index if not exists external_talk_messages_talk on public.external_talk_messages(talk_id, id);

-- Talks hold confidential limits, so browsers never read these tables. The server shows each person their own.
alter table public.external_search_cache enable row level security;
alter table public.external_talks enable row level security;
alter table public.external_talk_messages enable row level security;
revoke all on public.external_search_cache, public.external_talks, public.external_talk_messages from anon, authenticated;

-- Selling on other marketplaces: which ones a person uses, and where each listing is posted.

create table if not exists public.marketplace_connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  marketplace text not null check (marketplace in ('ebay','facebook','offerup','craigslist','mercari','poshmark','depop','nextdoor')),
  -- 'assisted' means the person posts there themselves. Only 'active' holds credentials.
  status text not null default 'assisted' check (status in ('assisted','active','expired')),
  account_name text,
  external_user_id text,
  refresh_token_enc text,
  access_token_enc text,
  access_expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, marketplace)
);
create index if not exists marketplace_connections_external on public.marketplace_connections(marketplace, external_user_id) where external_user_id is not null;
drop trigger if exists marketplace_connections_touch on public.marketplace_connections;
create trigger marketplace_connections_touch before update on public.marketplace_connections for each row execute function public.touch_updated_at();

create table if not exists public.external_postings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  listing_id uuid not null references public.listings(id) on delete cascade,
  marketplace text not null check (marketplace in ('ebay','facebook','offerup','craigslist','mercari','poshmark','depop','nextdoor')),
  -- automatic: posted through the marketplace's API, so Amidly can take it down itself.
  automatic boolean not null default false,
  -- take_down: still up over there, and the person has to remove it.
  status text not null default 'live' check (status in ('publishing','live','take_down','paused','removed','sold')),
  url text,
  external_id text,
  offer_id text,
  price_cents bigint not null check (price_cents > 0),
  last_error text,
  checked_at timestamptz,
  posted_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (listing_id, marketplace)
);
create index if not exists external_postings_open on public.external_postings(status, checked_at) where status in ('live','take_down','paused');
create index if not exists external_postings_user on public.external_postings(user_id);
drop trigger if exists external_postings_touch on public.external_postings;
create trigger external_postings_touch before update on public.external_postings for each row execute function public.touch_updated_at();

alter table public.marketplace_connections enable row level security;
alter table public.external_postings enable row level security;
-- Connections hold encrypted tokens, so browsers never read them, not even their own.
revoke all on public.marketplace_connections, public.external_postings from anon, authenticated;
grant select on public.external_postings to authenticated;
drop policy if exists own_postings on public.external_postings;
create policy own_postings on public.external_postings for select using (user_id = auth.uid());

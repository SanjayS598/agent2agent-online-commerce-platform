-- Exchange — core marketplace schema
-- Money is stored as integer cents. Statuses are CHECK-constrained text so state
-- machines can evolve without enum migrations; transitions are guarded by triggers.

create extension if not exists pg_trgm with schema extensions;
create extension if not exists vector with schema extensions;

-- ───────────────────────────── helpers ─────────────────────────────
create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ───────────────────────────── identity ─────────────────────────────
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '',
  handle text unique,
  avatar_url text,
  city text,
  region text,
  postal_code text,
  lat double precision,
  lng double precision,
  role text not null default 'user' check (role in ('user','support','admin')),
  onboarding_step int not null default 0,
  onboarding_completed_at timestamptz,
  notification_prefs jsonb not null default '{"email_digest":"daily","push":true,"quiet_hours":{"enabled":false,"start":"22:00","end":"07:00"},"immediate":["action","important"]}'::jsonb,
  theme text not null default 'system' check (theme in ('light','dark','system')),
  is_seeded boolean not null default false,
  suspended_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger profiles_touch before update on public.profiles for each row execute function public.touch_updated_at();

create table public.agents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  handle text not null unique,
  name text not null,
  kind text not null default 'platform' check (kind in ('platform','external')),
  autonomy_mode text not null default 'negotiate' check (autonomy_mode in ('scout','negotiate','autonomous')),
  status text not null default 'active' check (status in ('active','paused','suspended')),
  paused_until timestamptz,
  pause_reason text,
  reputation_score numeric(4,2) not null default 5.00,
  completed_transactions int not null default 0,
  is_seeded boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index agents_one_platform_per_user on public.agents(user_id) where kind = 'platform';
create trigger agents_touch before update on public.agents for each row execute function public.touch_updated_at();

create table public.agent_preferences (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  agent_id uuid not null references public.agents(id) on delete cascade,
  kind text not null check (kind in ('category','brand','condition','interest','negotiation','shipping','location','requirement','spending_range','rejected','delivery','other')),
  value text not null,
  source text not null default 'declared' check (source in ('declared','learned')),
  confidence numeric(3,2) not null default 1.0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, kind, value)
);
create trigger agent_preferences_touch before update on public.agent_preferences for each row execute function public.touch_updated_at();

-- Hard financial authorization: separate from soft preferences. Only the
-- authenticated owner (via an explicit, audited server route) may change it.
create table public.agent_permissions (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  max_per_transaction_cents bigint not null default 20000 check (max_per_transaction_cents >= 0),
  daily_limit_cents bigint not null default 30000 check (daily_limit_cents >= 0),
  weekly_limit_cents bigint not null default 50000 check (weekly_limit_cents >= 0),
  monthly_limit_cents bigint not null default 50000 check (monthly_limit_cents >= 0),
  max_shipping_cents bigint not null default 3000 check (max_shipping_cents >= 0),
  approval_threshold_cents bigint not null default 0 check (approval_threshold_cents >= 0),
  auto_purchase_enabled boolean not null default false,
  auto_sale_enabled boolean not null default false,
  auto_purchase_categories text[] not null default '{}',
  restricted_categories text[] not null default '{}',
  default_payment_method_id uuid,
  default_payout_account_id uuid,
  purchasing_paused_until timestamptz,
  version int not null default 1,
  updated_at timestamptz not null default now()
);

create table public.permission_changes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  actor text not null check (actor in ('user','admin','system')),
  before jsonb not null,
  after jsonb not null,
  reason text,
  ip text,
  created_at timestamptz not null default now()
);

create table public.ai_provider_connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  provider text not null check (provider in ('platform','anthropic','openai','gemini','openai_compatible','chatgpt_subscription','external_agent')),
  label text not null,
  model text,
  base_url text,
  credential_ciphertext text,
  credential_hint text,
  status text not null default 'active' check (status in ('active','error','disabled','planned')),
  is_default boolean not null default false,
  fallback_authorized boolean not null default false,
  monthly_token_budget bigint,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index ai_conn_one_default on public.ai_provider_connections(user_id) where is_default;
create trigger ai_conn_touch before update on public.ai_provider_connections for each row execute function public.touch_updated_at();

create table public.external_agent_credentials (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  agent_id uuid not null references public.agents(id) on delete cascade,
  name text not null,
  key_prefix text not null,
  key_hash text not null unique,
  scopes text[] not null default '{}',
  last_used_at timestamptz,
  expires_at timestamptz,
  revoked_at timestamptz,
  revoked_reason text,
  created_at timestamptz not null default now()
);

create table public.user_addresses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('shipping','return','pickup')),
  label text not null default '',
  name text not null default '',
  line1 text not null,
  line2 text,
  city text not null,
  region text not null,
  postal_code text not null,
  country text not null default 'US',
  phone text,
  lat double precision,
  lng double precision,
  availability jsonb,
  is_default boolean not null default false,
  verified boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger addr_touch before update on public.user_addresses for each row execute function public.touch_updated_at();

create table public.fulfillment_preferences (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  preferred_carriers text[] not null default '{}',
  delivery_speed text not null default 'standard' check (delivery_speed in ('economy','standard','express')),
  packaging_notes text,
  max_shipping_cents bigint not null default 3000,
  local_preference text not null default 'either' check (local_preference in ('local','shipped','either')),
  pickup_radius_miles int not null default 15,
  updated_at timestamptz not null default now()
);

create table public.payment_methods (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  provider text not null default 'stripe',
  provider_ref text not null,
  provider_customer_ref text,
  kind text not null check (kind in ('card','bank_account','wallet')),
  brand text,
  last4 text,
  exp_month int,
  exp_year int,
  test_behavior text,
  is_default boolean not null default false,
  status text not null default 'active' check (status in ('active','requires_action','detached')),
  is_sandbox boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.payout_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  provider text not null default 'stripe',
  provider_account_ref text not null,
  bank_name text,
  last4 text,
  status text not null default 'active' check (status in ('pending','active','restricted','disabled')),
  is_default boolean not null default false,
  is_sandbox boolean not null default true,
  created_at timestamptz not null default now()
);

-- ───────────────────────────── catalog / inventory ─────────────────────────────
create table public.categories (
  slug text primary key,
  name text not null,
  parent_slug text references public.categories(slug),
  question_template jsonb not null default '[]'::jsonb,
  is_prohibited boolean not null default false,
  sort int not null default 0
);

create table public.inventory_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  brand text,
  model text,
  product_key text,
  category text not null references public.categories(slug),
  specs jsonb not null default '{}'::jsonb,
  verified_specs jsonb not null default '{}'::jsonb,
  condition text not null default 'good' check (condition in ('new','like_new','good','fair','poor')),
  condition_notes text,
  defects text[] not null default '{}',
  purchase_price_cents bigint,
  purchased_at date,
  estimated_value_cents bigint,
  estimate_confidence text check (estimate_confidence in ('high','medium','low','none')),
  estimate_updated_at timestamptz,
  visibility text not null default 'private' check (visibility in ('private','discoverable','listed')),
  attractive_offer_cents bigint,
  weight_oz int,
  dimensions jsonb,
  is_seeded boolean not null default false,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index inventory_user_idx on public.inventory_items(user_id);
create index inventory_discoverable_idx on public.inventory_items(category) where visibility = 'discoverable';
create trigger inventory_touch before update on public.inventory_items for each row execute function public.touch_updated_at();

create table public.inventory_media (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.inventory_items(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null default 'image' check (kind in ('image','video')),
  storage_path text,
  url text,
  position int not null default 0,
  created_at timestamptz not null default now(),
  check (storage_path is not null or url is not null)
);
create index inventory_media_item_idx on public.inventory_media(item_id);

create table public.listings (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.inventory_items(id) on delete cascade,
  seller_user_id uuid not null references public.profiles(id) on delete cascade,
  seller_agent_id uuid not null references public.agents(id),
  mission_id uuid,
  title text not null,
  description text not null default '',
  category text not null references public.categories(slug),
  brand text,
  product_key text,
  tags text[] not null default '{}',
  specs jsonb not null default '{}'::jsonb,
  condition text not null check (condition in ('new','like_new','good','fair','poor')),
  disclosures text[] not null default '{}',
  faq jsonb not null default '[]'::jsonb,
  price_cents bigint not null check (price_cents > 0),
  currency text not null default 'USD',
  ships boolean not null default true,
  local_pickup boolean not null default true,
  shipping_payer text not null default 'buyer' check (shipping_payer in ('buyer','seller','split')),
  weight_oz int,
  city text,
  region text,
  postal_code text,
  lat double precision,
  lng double precision,
  status text not null default 'draft' check (status in ('draft','active','reserved','sold','withdrawn','expired')),
  strategy text not null default 'balanced' check (strategy in ('quick','max_price','balanced','deadline','auto_reduce')),
  deadline_at timestamptz,
  auto_reduce jsonb,
  view_count int not null default 0,
  flagged boolean not null default false,
  flag_reason text,
  is_seeded boolean not null default false,
  search_tsv tsvector,
  embedding extensions.vector(1536),
  published_at timestamptz,
  sold_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index listings_status_idx on public.listings(status, category);
create index listings_seller_idx on public.listings(seller_user_id);
create index listings_tsv_idx on public.listings using gin(search_tsv);
create index listings_title_trgm on public.listings using gin(title extensions.gin_trgm_ops);
create unique index listings_one_live_per_item on public.listings(item_id) where status in ('draft','active','reserved');
create trigger listings_touch before update on public.listings for each row execute function public.touch_updated_at();

-- Confidential reservation price: owner-only, never exposed to counterparties.
create table public.listing_private (
  listing_id uuid primary key references public.listings(id) on delete cascade,
  seller_user_id uuid not null references public.profiles(id) on delete cascade,
  min_price_cents bigint not null check (min_price_cents > 0),
  floor_reduction_cents bigint,
  notes text,
  updated_at timestamptz not null default now()
);

create or replace function public.listings_tsv_refresh() returns trigger
language plpgsql as $$
begin
  new.search_tsv :=
    setweight(to_tsvector('english', coalesce(new.title,'')), 'A') ||
    setweight(to_tsvector('english', coalesce(new.brand,'') || ' ' || coalesce(new.product_key,'') || ' ' || array_to_string(new.tags,' ')), 'B') ||
    setweight(to_tsvector('english', coalesce(new.description,'')), 'C');
  return new;
end $$;
create trigger listings_tsv before insert or update of title, brand, tags, description, product_key on public.listings
  for each row execute function public.listings_tsv_refresh();

-- ───────────────────────────── missions & demand ─────────────────────────────
create table public.missions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  agent_id uuid not null references public.agents(id),
  parent_mission_id uuid references public.missions(id) on delete cascade,
  kind text not null check (kind in ('buy','sell','trade','upgrade','liquidate')),
  title text not null,
  instruction text,
  status text not null default 'ACTIVE' check (status in ('DRAFT','ACTIVE','SEARCHING','NEGOTIATING','AWAITING_APPROVAL','EXECUTING','COMPLETED','PAUSED','EXPIRED','CANCELED','FAILED')),
  autonomy_override text check (autonomy_override in ('scout','negotiate','autonomous')),
  strategy text not null default 'balanced',
  budget_cents bigint,
  target_cents bigint,
  min_proceeds_cents bigint,
  params jsonb not null default '{}'::jsonb,
  max_rounds int not null default 6,
  max_parallel int not null default 3,
  inference_budget_tokens bigint not null default 60000,
  tokens_used bigint not null default 0,
  result jsonb,
  status_reason text,
  expires_at timestamptz,
  completed_at timestamptz,
  is_seeded boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index missions_user_idx on public.missions(user_id, status);
create trigger missions_touch before update on public.missions for each row execute function public.touch_updated_at();
alter table public.listings add constraint listings_mission_fk foreign key (mission_id) references public.missions(id) on delete set null;

create table public.buying_intents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  agent_id uuid not null references public.agents(id),
  mission_id uuid references public.missions(id) on delete cascade,
  title text not null,
  query text not null,
  category text references public.categories(slug),
  product_key text,
  brand text,
  required_specs jsonb not null default '{}'::jsonb,
  preferred_specs jsonb not null default '{}'::jsonb,
  keywords text[] not null default '{}',
  min_condition text not null default 'fair' check (min_condition in ('new','like_new','good','fair','poor')),
  delivery text not null default 'either' check (delivery in ('ship','pickup','either')),
  radius_miles int,
  lat double precision,
  lng double precision,
  city text,
  region text,
  status text not null default 'active' check (status in ('active','paused','fulfilled','canceled','expired')),
  is_public_demand boolean not null default true,
  is_seeded boolean not null default false,
  search_tsv tsvector generated always as (to_tsvector('english', coalesce(title,'') || ' ' || coalesce(query,'') || ' ' || coalesce(brand,'') || ' ' || coalesce(product_key,''))) stored,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index intents_status_idx on public.buying_intents(status, category);
create index intents_tsv_idx on public.buying_intents using gin(search_tsv);
create trigger intents_touch before update on public.buying_intents for each row execute function public.touch_updated_at();

create table public.intent_private (
  intent_id uuid primary key references public.buying_intents(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  max_total_cents bigint not null check (max_total_cents > 0),
  target_cents bigint,
  updated_at timestamptz not null default now()
);

create table public.matches (
  id uuid primary key default gen_random_uuid(),
  intent_id uuid not null references public.buying_intents(id) on delete cascade,
  listing_id uuid references public.listings(id) on delete cascade,
  inventory_item_id uuid references public.inventory_items(id) on delete cascade,
  buyer_user_id uuid not null references public.profiles(id) on delete cascade,
  seller_user_id uuid not null references public.profiles(id) on delete cascade,
  score numeric(6,4) not null,
  reasons jsonb not null default '{}'::jsonb,
  compatibility text not null default 'possible' check (compatibility in ('likely','possible','unlikely')),
  status text not null default 'new' check (status in ('new','notified','negotiating','dismissed','converted','stale')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (listing_id is not null or inventory_item_id is not null)
);
create unique index matches_intent_listing on public.matches(intent_id, listing_id) where listing_id is not null;
create unique index matches_intent_item on public.matches(intent_id, inventory_item_id) where inventory_item_id is not null;
create trigger matches_touch before update on public.matches for each row execute function public.touch_updated_at();

-- ───────────────────────────── negotiation ─────────────────────────────
create table public.negotiations (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings(id) on delete cascade,
  intent_id uuid references public.buying_intents(id) on delete set null,
  match_id uuid references public.matches(id) on delete set null,
  buyer_mission_id uuid references public.missions(id) on delete set null,
  seller_mission_id uuid references public.missions(id) on delete set null,
  buyer_user_id uuid not null references public.profiles(id) on delete cascade,
  seller_user_id uuid not null references public.profiles(id) on delete cascade,
  buyer_agent_id uuid not null references public.agents(id),
  seller_agent_id uuid not null references public.agents(id),
  status text not null default 'INITIATED' check (status in ('INITIATED','ACTIVE','OFFER_PENDING','CONDITIONALLY_ACCEPTED','ACCEPTED','REJECTED','WITHDRAWN','EXPIRED','CANCELED')),
  status_reason text,
  round int not null default 0,
  max_rounds int not null default 8,
  turn text check (turn in ('buyer','seller')),
  last_buyer_cents bigint,
  last_seller_cents bigint,
  agreed_cents bigint,
  agreed_terms jsonb,
  delivery_method text check (delivery_method in ('ship','pickup')),
  buyer_paused boolean not null default false,
  seller_paused boolean not null default false,
  buyer_instructions text,
  seller_instructions text,
  buyer_tokens_used bigint not null default 0,
  seller_tokens_used bigint not null default 0,
  is_seeded boolean not null default false,
  expires_at timestamptz not null default (now() + interval '48 hours'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index neg_buyer_idx on public.negotiations(buyer_user_id, status);
create index neg_seller_idx on public.negotiations(seller_user_id, status);
create index neg_listing_idx on public.negotiations(listing_id);
create unique index neg_one_open_per_pair on public.negotiations(listing_id, buyer_user_id)
  where status in ('INITIATED','ACTIVE','OFFER_PENDING','CONDITIONALLY_ACCEPTED');
create trigger neg_touch before update on public.negotiations for each row execute function public.touch_updated_at();

create table public.offers (
  id uuid primary key default gen_random_uuid(),
  negotiation_id uuid not null references public.negotiations(id) on delete cascade,
  from_agent_id uuid not null references public.agents(id),
  side text not null check (side in ('buyer','seller')),
  price_cents bigint not null check (price_cents > 0),
  currency text not null default 'USD',
  delivery_method text check (delivery_method in ('ship','pickup')),
  shipping_payer text check (shipping_payer in ('buyer','seller','split')),
  conditions text[] not null default '{}',
  bundle_listing_ids uuid[] not null default '{}',
  status text not null default 'pending' check (status in ('pending','accepted','rejected','countered','withdrawn','expired','superseded')),
  expires_at timestamptz,
  created_at timestamptz not null default now()
);
create index offers_neg_idx on public.offers(negotiation_id, created_at);

create table public.negotiation_messages (
  id uuid primary key default gen_random_uuid(),
  negotiation_id uuid not null references public.negotiations(id) on delete cascade,
  sender_agent_id uuid not null references public.agents(id),
  recipient_agent_id uuid not null references public.agents(id),
  side text not null check (side in ('buyer','seller','system')),
  type text not null check (type in ('product_inquiry','clarification_request','clarification_response','initial_offer','counter_offer','conditional_offer','bundled_offer','trade_proposal','acceptance','rejection','withdrawal','reservation_request','system')),
  offer_id uuid references public.offers(id) on delete set null,
  terms jsonb,
  body text not null default '',
  round int not null default 0,
  expires_at timestamptz,
  created_at timestamptz not null default now()
);
create index negmsg_neg_idx on public.negotiation_messages(negotiation_id, created_at);

-- Inventory locks: at most one live hold per listing → no double-selling.
create table public.reservations (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings(id) on delete cascade,
  negotiation_id uuid references public.negotiations(id) on delete set null,
  buyer_user_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'held' check (status in ('held','committed','released','expired')),
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index reservations_one_live on public.reservations(listing_id) where status in ('held','committed');
create trigger reservations_touch before update on public.reservations for each row execute function public.touch_updated_at();

create table public.spending_budgets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  scope text not null check (scope in ('mission','category')),
  mission_id uuid references public.missions(id) on delete cascade,
  category text references public.categories(slug),
  limit_cents bigint not null check (limit_cents >= 0),
  created_at timestamptz not null default now()
);

create table public.spending_reservations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  mission_id uuid references public.missions(id) on delete set null,
  negotiation_id uuid references public.negotiations(id) on delete set null,
  transaction_id uuid,
  amount_cents bigint not null check (amount_cents > 0),
  status text not null default 'held' check (status in ('held','captured','released','expired')),
  user_approved boolean not null default false,
  idempotency_key text not null unique,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index spend_user_idx on public.spending_reservations(user_id, status, created_at);
create trigger spend_touch before update on public.spending_reservations for each row execute function public.touch_updated_at();

create table public.approvals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('purchase','sale','permission_change','listing_publish','info_request','payment_authentication','trade','upgrade')),
  status text not null default 'pending' check (status in ('pending','approved','rejected','expired','superseded')),
  title text not null,
  summary text not null default '',
  payload jsonb not null default '{}'::jsonb,
  mission_id uuid references public.missions(id) on delete cascade,
  negotiation_id uuid references public.negotiations(id) on delete cascade,
  transaction_id uuid,
  listing_id uuid references public.listings(id) on delete cascade,
  response jsonb,
  expires_at timestamptz,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create index approvals_user_idx on public.approvals(user_id, status);

-- ───────────────────────────── transactions ─────────────────────────────
create table public.transactions (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique default ('EX-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,8))),
  negotiation_id uuid unique references public.negotiations(id) on delete set null,
  listing_id uuid not null references public.listings(id),
  buyer_user_id uuid not null references public.profiles(id),
  seller_user_id uuid not null references public.profiles(id),
  buyer_agent_id uuid references public.agents(id),
  seller_agent_id uuid references public.agents(id),
  buyer_mission_id uuid references public.missions(id) on delete set null,
  seller_mission_id uuid references public.missions(id) on delete set null,
  item_title text not null,
  price_cents bigint not null check (price_cents > 0),
  shipping_cents bigint not null default 0,
  tax_cents bigint not null default 0,
  buyer_fee_cents bigint not null default 0,
  platform_fee_cents bigint not null default 0,
  total_cents bigint not null,
  seller_net_cents bigint not null,
  currency text not null default 'USD',
  delivery_method text not null check (delivery_method in ('ship','pickup')),
  terms jsonb not null default '{}'::jsonb,
  status text not null default 'PENDING_AUTHORIZATION' check (status in ('PENDING_AUTHORIZATION','PENDING_PAYMENT','PAYMENT_AUTHENTICATION_REQUIRED','PAID','AWAITING_FULFILLMENT','SHIPPED','DELIVERED','COMPLETED','CANCELED','REFUNDED','DISPUTED')),
  status_reason text,
  authorization_mode text check (authorization_mode in ('autonomous','user_approved')),
  spending_reservation_id uuid references public.spending_reservations(id),
  reservation_id uuid references public.reservations(id),
  confirmation_code text,
  idempotency_key text not null unique,
  is_simulated boolean not null default true,
  is_seeded boolean not null default false,
  paid_at timestamptz,
  shipped_at timestamptz,
  delivered_at timestamptz,
  completed_at timestamptz,
  canceled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index tx_buyer_idx on public.transactions(buyer_user_id, created_at desc);
create index tx_seller_idx on public.transactions(seller_user_id, created_at desc);
create trigger tx_touch before update on public.transactions for each row execute function public.touch_updated_at();
alter table public.spending_reservations add constraint spend_tx_fk foreign key (transaction_id) references public.transactions(id) on delete set null;
alter table public.approvals add constraint approvals_tx_fk foreign key (transaction_id) references public.transactions(id) on delete cascade;

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  transaction_id uuid not null references public.transactions(id) on delete cascade,
  user_id uuid not null references public.profiles(id),
  payment_method_id uuid references public.payment_methods(id),
  provider text not null,
  provider_ref text,
  amount_cents bigint not null,
  application_fee_cents bigint not null default 0,
  status text not null default 'created' check (status in ('created','processing','requires_authentication','succeeded','failed','canceled','refunded','partially_refunded')),
  failure_reason text,
  next_action_url text,
  idempotency_key text not null unique,
  is_sandbox boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger payments_touch before update on public.payments for each row execute function public.touch_updated_at();

create table public.payouts (
  id uuid primary key default gen_random_uuid(),
  transaction_id uuid not null references public.transactions(id) on delete cascade,
  user_id uuid not null references public.profiles(id),
  payout_account_id uuid references public.payout_accounts(id),
  provider text not null,
  provider_ref text,
  amount_cents bigint not null,
  status text not null default 'pending' check (status in ('pending','scheduled','in_transit','paid','failed','held')),
  available_at timestamptz,
  is_sandbox boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger payouts_touch before update on public.payouts for each row execute function public.touch_updated_at();

create table public.shipments (
  id uuid primary key default gen_random_uuid(),
  transaction_id uuid not null unique references public.transactions(id) on delete cascade,
  method text not null check (method in ('ship','pickup')),
  provider text,
  carrier text,
  service text,
  tracking_number text,
  tracking_url text,
  status text not null default 'pending' check (status in ('pending','label_created','pickup_scheduled','in_transit','out_for_delivery','delivered','exception','return_to_sender','handed_over','canceled')),
  from_address jsonb,
  to_address jsonb,
  pickup_location jsonb,
  pickup_at timestamptz,
  packaging_instructions text,
  insured_cents bigint,
  eta date,
  events jsonb not null default '[]'::jsonb,
  is_simulated boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger shipments_touch before update on public.shipments for each row execute function public.touch_updated_at();

create table public.shipping_labels (
  id uuid primary key default gen_random_uuid(),
  shipment_id uuid not null references public.shipments(id) on delete cascade,
  kind text not null default 'outbound' check (kind in ('outbound','return')),
  provider text not null,
  provider_ref text,
  carrier text not null,
  service text not null,
  rate_cents bigint not null,
  tracking_number text not null,
  label_url text,
  is_test boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.returns (
  id uuid primary key default gen_random_uuid(),
  transaction_id uuid not null references public.transactions(id) on delete cascade,
  requested_by uuid not null references public.profiles(id),
  reason text not null,
  details text,
  status text not null default 'requested' check (status in ('requested','approved','label_issued','in_transit','received','refunded','rejected','canceled')),
  return_label_id uuid references public.shipping_labels(id),
  refund_cents bigint,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger returns_touch before update on public.returns for each row execute function public.touch_updated_at();

create table public.disputes (
  id uuid primary key default gen_random_uuid(),
  transaction_id uuid not null references public.transactions(id) on delete cascade,
  opened_by uuid not null references public.profiles(id),
  reason text not null,
  details text,
  evidence jsonb not null default '[]'::jsonb,
  status text not null default 'open' check (status in ('open','awaiting_response','under_review','resolved_buyer','resolved_seller','closed')),
  assigned_admin uuid references public.profiles(id),
  resolution text,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger disputes_touch before update on public.disputes for each row execute function public.touch_updated_at();

create table public.reviews (
  id uuid primary key default gen_random_uuid(),
  transaction_id uuid not null references public.transactions(id) on delete cascade,
  reviewer_user_id uuid not null references public.profiles(id) on delete cascade,
  reviewee_user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null check (role in ('buyer','seller')),
  rating int not null check (rating between 1 and 5),
  accuracy_rating int check (accuracy_rating between 1 and 5),
  comment text,
  created_at timestamptz not null default now(),
  unique (transaction_id, reviewer_user_id)
);

-- ───────────────────────────── trading ─────────────────────────────
create table public.trade_cycles (
  id uuid primary key default gen_random_uuid(),
  status text not null default 'proposed' check (status in ('proposed','conditionally_committed','committed','executing','completed','failed','expired','canceled')),
  summary text not null default '',
  expires_at timestamptz not null default (now() + interval '24 hours'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger trade_cycles_touch before update on public.trade_cycles for each row execute function public.touch_updated_at();

create table public.trade_legs (
  id uuid primary key default gen_random_uuid(),
  cycle_id uuid not null references public.trade_cycles(id) on delete cascade,
  giver_user_id uuid not null references public.profiles(id) on delete cascade,
  receiver_user_id uuid not null references public.profiles(id) on delete cascade,
  item_id uuid not null references public.inventory_items(id) on delete cascade,
  item_value_cents bigint not null,
  cash_adjustment_cents bigint not null default 0,
  giver_decision text not null default 'pending' check (giver_decision in ('pending','accepted','rejected')),
  created_at timestamptz not null default now()
);

-- ───────────────────────────── activity, chat, notifications ─────────────────────────────
create table public.agent_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete cascade,
  agent_id uuid references public.agents(id) on delete cascade,
  type text not null,
  title text not null,
  detail text,
  tone text not null default 'neutral' check (tone in ('neutral','positive','attention','negative')),
  refs jsonb not null default '{}'::jsonb,
  private_reasoning text,
  created_at timestamptz not null default now()
);
create index agent_events_user_idx on public.agent_events(user_id, created_at desc);

create table public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  thread text not null default 'main',
  role text not null check (role in ('user','agent')),
  content text not null default '',
  attachments jsonb not null default '[]'::jsonb,
  cards jsonb not null default '[]'::jsonb,
  state jsonb,
  created_at timestamptz not null default now()
);
create index chat_user_idx on public.chat_messages(user_id, thread, created_at);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  priority text not null check (priority in ('action','important','info')),
  title text not null,
  body text not null default '',
  link text,
  group_key text,
  emailed_at timestamptz,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user_idx on public.notifications(user_id, created_at desc);

create table public.provider_usage (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete cascade,
  connection_id uuid references public.ai_provider_connections(id) on delete set null,
  provider text not null,
  model text not null,
  purpose text not null,
  mission_id uuid references public.missions(id) on delete set null,
  negotiation_id uuid references public.negotiations(id) on delete set null,
  input_tokens int not null default 0,
  output_tokens int not null default 0,
  cost_micros bigint not null default 0,
  latency_ms int,
  ok boolean not null default true,
  created_at timestamptz not null default now()
);
create index provider_usage_user_idx on public.provider_usage(user_id, created_at desc);

create table public.market_observations (
  id uuid primary key default gen_random_uuid(),
  product_key text not null,
  category text not null,
  title text not null,
  price_cents bigint not null,
  condition text not null,
  source text not null check (source in ('platform_sale','seed_reference','listing_snapshot')),
  region text,
  observed_at timestamptz not null default now()
);
create index market_obs_key_idx on public.market_observations(product_key, observed_at desc);

-- ───────────────────────────── platform internals ─────────────────────────────
create table public.event_queue (
  id bigserial primary key,
  type text not null,
  payload jsonb not null default '{}'::jsonb,
  dedupe_key text unique,
  status text not null default 'pending' check (status in ('pending','processing','done','failed','dead')),
  attempts int not null default 0,
  max_attempts int not null default 5,
  run_at timestamptz not null default now(),
  locked_at timestamptz,
  locked_by text,
  last_error text,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
create index event_queue_ready_idx on public.event_queue(run_at) where status = 'pending';

create table public.rate_limits (
  key text primary key,
  window_start timestamptz not null,
  hits int not null
);

create table public.idempotency_keys (
  key text primary key,
  user_id uuid,
  response jsonb,
  created_at timestamptz not null default now()
);

create table public.prohibited_terms (
  id uuid primary key default gen_random_uuid(),
  term text not null unique,
  reason text not null,
  created_at timestamptz not null default now()
);

create table public.feature_flags (
  key text primary key,
  enabled boolean not null default false,
  description text not null default '',
  updated_at timestamptz not null default now()
);

create table public.admin_audit (
  id uuid primary key default gen_random_uuid(),
  admin_user_id uuid references public.profiles(id),
  action text not null,
  target_type text not null,
  target_id text,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table public.webhook_events (
  id text primary key,
  provider text not null,
  type text not null,
  payload jsonb not null,
  processed_at timestamptz,
  created_at timestamptz not null default now()
);

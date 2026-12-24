-- Product specification: net-payout minimums, selling-agent configuration, wishlists, commitment limits,
-- manual takeover, delayed settlement, plans, trust & safety, notification delivery, demand intelligence.

-- ───────────── selling configuration (confidential to the seller) ─────────────
alter table public.listing_private
  add column if not exists min_net_cents bigint check (min_net_cents > 0),
  add column if not exists allow_auto_reduce boolean not null default false,
  add column if not exists max_reduction_pct int not null default 0 check (max_reduction_pct between 0 and 90),
  add column if not exists original_price_cents bigint,
  add column if not exists allow_shipping_negotiation boolean not null default false,
  add column if not exists comparable_requires_approval boolean not null default false,
  add column if not exists publish_after_mission uuid references public.missions(id) on delete set null,
  add column if not exists serial_hash text;
comment on column public.listing_private.min_net_cents is 'Least the seller will receive after the platform fee and any shipping they pay. Null on listings created before 0008, where min_price_cents (gross) applies.';
create index if not exists listing_private_serial_idx on public.listing_private(serial_hash) where serial_hash is not null;

alter table public.listings drop constraint if exists listings_strategy_check;
alter table public.listings add constraint listings_strategy_check check (strategy in ('quick','max_price','balanced','deadline','auto_reduce','fixed'));
alter table public.listings
  add column if not exists subcategory text,
  add column if not exists model text,
  add column if not exists accessories text[] not null default '{}',
  add column if not exists accepts_returns boolean not null default true,
  add column if not exists handling_days int not null default 2 check (handling_days between 0 and 14);

-- ───────────── inventory ─────────────
alter table public.inventory_items
  add column if not exists never_sell boolean not null default false,
  add column if not exists disposition text check (disposition in ('sold','donated','discarded','traded')),
  add column if not exists disposed_at timestamptz,
  add column if not exists source_transaction_id uuid references public.transactions(id) on delete set null,
  add column if not exists subcategory text;
create unique index if not exists inventory_source_tx on public.inventory_items(source_transaction_id) where source_transaction_id is not null;
alter table public.profiles
  add column if not exists auto_add_purchases boolean not null default true,
  add column if not exists last_digest_at timestamptz,
  add column if not exists verification_status text not null default 'unverified' check (verification_status in ('unverified','pending','verified','rejected')),
  add column if not exists verified_at timestamptz;

-- ───────────── buying missions ─────────────
alter table public.missions add column if not exists autonomy_consent_at timestamptz;
comment on column public.missions.autonomy_consent_at is 'Set when the owner re-authenticated to give this mission MORE autonomy than the agent default. Without it an override can only narrow.';
alter table public.buying_intents
  add column if not exists brands text[] not null default '{}',
  add column if not exists min_seller_reputation numeric(3,2) not null default 0,
  add column if not exists alternative_keys text[] not null default '{}',
  add column if not exists alternatives text[] not null default '{}',
  add column if not exists returns_required boolean not null default false,
  add column if not exists share_indicative_budget boolean not null default false;

alter table public.agent_permissions
  add column if not exists max_outstanding_cents bigint not null default 50000 check (max_outstanding_cents >= 0),
  add column if not exists min_seller_reputation numeric(3,2) not null default 0 check (min_seller_reputation between 0 and 5);
update public.agent_permissions set max_outstanding_cents = greatest(max_outstanding_cents, weekly_limit_cents);

-- ───────────── negotiation ─────────────
alter table public.negotiations
  add column if not exists buyer_manual boolean not null default false,
  add column if not exists seller_manual boolean not null default false,
  add column if not exists shipping_payer text check (shipping_payer in ('buyer','seller','split')),
  add column if not exists held_at timestamptz;

-- ───────────── wishlists ─────────────
create table if not exists public.wishlist_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  query text not null default '',
  listing_id uuid references public.listings(id) on delete set null,
  product_key text,
  category text references public.categories(slug),
  min_condition text not null default 'fair' check (min_condition in ('new','like_new','good','fair','poor')),
  target_cents bigint check (target_cents > 0),
  baseline_cents bigint,
  last_price_cents bigint,
  last_value_cents bigint,
  seen_listing_ids uuid[] not null default '{}',
  last_alert text,
  last_alert_at timestamptz,
  mission_id uuid references public.missions(id) on delete set null,
  status text not null default 'watching' check (status in ('watching','converted','archived')),
  checked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists wishlist_user_idx on public.wishlist_items(user_id, status);
create unique index if not exists wishlist_one_listing on public.wishlist_items(user_id, listing_id) where listing_id is not null and status = 'watching';
drop trigger if exists wishlist_touch on public.wishlist_items;
create trigger wishlist_touch before update on public.wishlist_items for each row execute function public.touch_updated_at();

-- ───────────── external marketplace discovery (referrals only) ─────────────
create table if not exists public.external_offers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  mission_id uuid not null references public.missions(id) on delete cascade,
  source text not null,
  external_id text not null,
  title text not null,
  price_cents bigint not null,
  shipping_cents bigint,
  condition text,
  seller_rating numeric(5,2),
  url text not null,
  fetched_at timestamptz not null default now(),
  unique (mission_id, source, external_id)
);

-- ───────────── recurring upgrades ─────────────
create table if not exists public.upgrade_plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  item_id uuid references public.inventory_items(id) on delete set null,
  current_title text not null,
  current_product_key text,
  target_title text not null,
  target_product_key text,
  mode text not null check (mode in ('interval','affordable')),
  every_months int check (every_months between 1 and 120),
  max_net_cents bigint not null check (max_net_cents >= 0),
  next_at timestamptz,
  last_estimate_net_cents bigint,
  last_notified_at timestamptz,
  status text not null default 'active' check (status in ('active','paused','ended')),
  created_at timestamptz not null default now()
);
create index if not exists upgrade_plans_user on public.upgrade_plans(user_id, status);

-- ───────────── plans ─────────────
create table if not exists public.subscriptions (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  plan text not null default 'free' check (plan in ('free','pro')),
  status text not null default 'active' check (status in ('active','past_due','canceled')),
  provider text not null default 'sandbox',
  provider_ref text unique,
  provider_customer_ref text,
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  updated_at timestamptz not null default now()
);

-- ───────────── money: settlement, reversals, audit ledger ─────────────
alter table public.payouts drop constraint if exists payouts_status_check;
alter table public.payouts add constraint payouts_status_check check (status in ('pending','scheduled','in_transit','paid','failed','held','reversed','canceled'));
alter table public.payouts add column if not exists reversal_ref text;
create unique index if not exists payouts_one_per_tx on public.payouts(transaction_id);
alter table public.payments
  add column if not exists attempt int not null default 1,
  add column if not exists charge_ref text,
  add column if not exists refunded_cents bigint not null default 0;

create table if not exists public.ledger_entries (
  id bigint generated always as identity primary key,
  transaction_id uuid references public.transactions(id) on delete set null,
  user_id uuid references public.profiles(id) on delete set null,
  kind text not null check (kind in ('charge','refund','payout','payout_reversal','platform_fee','shipping_label','chargeback','subscription')),
  amount_cents bigint not null,
  provider text not null,
  provider_ref text,
  entry_key text not null unique,
  created_at timestamptz not null default now()
);
create index if not exists ledger_tx_idx on public.ledger_entries(transaction_id);
create or replace function public.ledger_immutable() returns trigger language plpgsql as $$
begin
  -- Foreign keys may null out references when an account is deleted; amounts and kinds never change.
  if tg_op = 'DELETE' or new.amount_cents is distinct from old.amount_cents or new.kind is distinct from old.kind or new.entry_key is distinct from old.entry_key or new.provider_ref is distinct from old.provider_ref then
    raise exception 'ledger entries are append-only' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists ledger_guard on public.ledger_entries;
create trigger ledger_guard before update or delete on public.ledger_entries for each row execute function public.ledger_immutable();

-- ───────────── fulfillment ─────────────
alter table public.shipments
  add column if not exists pickup_proposal jsonb,
  add column if not exists reminded_at timestamptz;

-- ───────────── trust & safety ─────────────
create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_user_id uuid not null references public.profiles(id) on delete cascade,
  listing_id uuid references public.listings(id) on delete cascade,
  reported_user_id uuid references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('stolen','counterfeit','prohibited','misleading','harassment','other')),
  details text not null default '',
  serial_hash text,
  status text not null default 'open' check (status in ('open','reviewing','actioned','dismissed')),
  resolution text,
  handled_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
create unique index if not exists reports_once on public.reports(reporter_user_id, listing_id, kind) where status in ('open','reviewing');
create table if not exists public.stolen_serials (
  serial_hash text primary key,
  report_id uuid references public.reports(id) on delete set null,
  created_at timestamptz not null default now()
);
create table if not exists public.risk_flags (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete cascade,
  listing_id uuid references public.listings(id) on delete cascade,
  transaction_id uuid references public.transactions(id) on delete cascade,
  code text not null,
  score int not null default 1,
  detail text not null default '',
  status text not null default 'open' check (status in ('open','cleared','confirmed')),
  created_at timestamptz not null default now()
);
create unique index if not exists risk_flags_once on public.risk_flags(code, coalesce(listing_id, transaction_id, user_id)) where status = 'open';

-- ───────────── notification delivery ─────────────
alter table public.notifications add column if not exists category text not null default 'activity' check (category in ('action','important','opportunity','activity'));
update public.notifications set category = case priority when 'action' then 'action' when 'important' then 'important' else 'activity' end;
alter table public.notifications add column if not exists pushed_at timestamptz;
create index if not exists notifications_undelivered on public.notifications(created_at) where emailed_at is null and read_at is null;
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);

-- ───────────── row security for everything new ─────────────
do $$
declare t text;
begin
  foreach t in array array['wishlist_items','external_offers','upgrade_plans','subscriptions','ledger_entries','reports','stolen_serials','risk_flags','push_subscriptions'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;
grant select on public.wishlist_items, public.external_offers, public.upgrade_plans, public.subscriptions to authenticated;
drop policy if exists own_wishlist on public.wishlist_items;
create policy own_wishlist on public.wishlist_items for select using (user_id = auth.uid());
drop policy if exists own_external on public.external_offers;
create policy own_external on public.external_offers for select using (user_id = auth.uid());
drop policy if exists own_upgrade_plans on public.upgrade_plans;
create policy own_upgrade_plans on public.upgrade_plans for select using (user_id = auth.uid());
drop policy if exists own_subscription on public.subscriptions;
create policy own_subscription on public.subscriptions for select using (user_id = auth.uid());

-- Confidential columns: row policies let both parties read a negotiation or transaction, and anyone read an active
-- listing, so the private columns on those rows are withheld from browser roles (Realtime honours column grants).
revoke select on public.listings from anon, authenticated;
grant select (id, item_id, seller_user_id, seller_agent_id, title, description, category, subcategory, brand, model, product_key, tags, specs, condition,
  disclosures, faq, accessories, price_cents, currency, ships, local_pickup, shipping_payer, accepts_returns, handling_days, weight_oz, city, region,
  status, view_count, is_seeded, published_at, sold_at, created_at, updated_at) on public.listings to anon, authenticated;
revoke select on public.negotiations from anon, authenticated;
grant select (id, listing_id, buyer_user_id, seller_user_id, buyer_agent_id, seller_agent_id, status, round, max_rounds, turn, last_buyer_cents, last_seller_cents,
  agreed_cents, agreed_terms, delivery_method, shipping_payer, is_seeded, expires_at, created_at, updated_at) on public.negotiations to authenticated;
revoke select on public.transactions from anon, authenticated;
grant select (id, reference, negotiation_id, listing_id, buyer_user_id, seller_user_id, item_title, price_cents, shipping_cents, currency, delivery_method, status,
  is_simulated, paid_at, shipped_at, delivered_at, completed_at, canceled_at, created_at, updated_at) on public.transactions to authenticated;

-- ───────────── spending: add the outstanding-commitment ceiling ─────────────
create or replace function public.outstanding_commitments(p_user uuid) returns bigint
language sql stable security definer set search_path = public as $$
  select coalesce(sum(r.amount_cents), 0)::bigint
    from public.spending_reservations r
    left join public.transactions t on t.id = r.transaction_id
   where r.user_id = p_user
     and (r.status = 'held' or (r.status = 'captured' and t.status in ('PENDING_PAYMENT','PAYMENT_AUTHENTICATION_REQUIRED','PAID','AWAITING_FULFILLMENT','SHIPPED','DELIVERED','DISPUTED')));
$$;

create or replace function public.reserve_spend(
  p_user uuid, p_amount bigint, p_mission uuid, p_negotiation uuid, p_idempotency_key text, p_enforce_limits boolean, p_ttl_minutes int default 30
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  perms public.agent_permissions;
  existing public.spending_reservations;
  v_day bigint; v_week bigint; v_month bigint; v_mission bigint; v_budget bigint; v_id uuid;
begin
  if p_amount <= 0 then return jsonb_build_object('ok', false, 'code', 'invalid_amount'); end if;
  perform pg_advisory_xact_lock(hashtextextended('spend:' || p_user::text, 0));
  select * into existing from public.spending_reservations where idempotency_key = p_idempotency_key;
  if found then
    return jsonb_build_object('ok', existing.status in ('held','captured'), 'reservation_id', existing.id, 'code', 'idempotent_replay', 'status', existing.status);
  end if;
  select * into perms from public.agent_permissions where user_id = p_user;
  if not found then return jsonb_build_object('ok', false, 'code', 'no_permissions'); end if;
  if perms.purchasing_paused_until is not null and perms.purchasing_paused_until > now() then
    return jsonb_build_object('ok', false, 'code', 'purchasing_paused');
  end if;
  if p_mission is not null then
    select budget_cents into v_budget from public.missions where id = p_mission and user_id = p_user;
    if v_budget is not null then
      select coalesce(sum(amount_cents),0) into v_mission from public.spending_reservations where mission_id = p_mission and status in ('held','captured');
      if v_mission + p_amount > v_budget then
        return jsonb_build_object('ok', false, 'code', 'mission_budget_exceeded', 'remaining_cents', greatest(v_budget - v_mission, 0));
      end if;
    end if;
  end if;
  if p_enforce_limits then
    if p_amount > perms.max_per_transaction_cents then return jsonb_build_object('ok', false, 'code', 'per_transaction_limit'); end if;
    if public.outstanding_commitments(p_user) + p_amount > perms.max_outstanding_cents then return jsonb_build_object('ok', false, 'code', 'outstanding_limit'); end if;
    select
      coalesce(sum(amount_cents) filter (where created_at >= date_trunc('day', now())), 0),
      coalesce(sum(amount_cents) filter (where created_at >= date_trunc('week', now())), 0),
      coalesce(sum(amount_cents) filter (where created_at >= date_trunc('month', now())), 0)
    into v_day, v_week, v_month
    from public.spending_reservations
    where user_id = p_user and status in ('held','captured') and created_at >= date_trunc('month', now()) - interval '7 days';
    if v_day + p_amount > perms.daily_limit_cents then return jsonb_build_object('ok', false, 'code', 'daily_limit'); end if;
    if v_week + p_amount > perms.weekly_limit_cents then return jsonb_build_object('ok', false, 'code', 'weekly_limit'); end if;
    if v_month + p_amount > perms.monthly_limit_cents then return jsonb_build_object('ok', false, 'code', 'monthly_limit'); end if;
  end if;
  insert into public.spending_reservations (user_id, mission_id, negotiation_id, amount_cents, status, user_approved, idempotency_key, expires_at)
  values (p_user, p_mission, p_negotiation, p_amount, 'held', not p_enforce_limits, p_idempotency_key, now() + make_interval(mins => p_ttl_minutes))
  returning id into v_id;
  return jsonb_build_object('ok', true, 'reservation_id', v_id, 'code', 'reserved');
end $$;

-- A refund gives the buyer their allowance back.
create or replace function public.refund_spend(p_transaction uuid) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  update public.spending_reservations set status = 'released' where transaction_id = p_transaction and status in ('held','captured');
  return found;
end $$;

-- ───────────── matching: alternatives, and items that become open to offers ─────────────
create or replace function public.intent_candidates_for_listing(p_listing uuid)
returns table (intent_id uuid, text_rank real)
language sql stable security definer set search_path = public, extensions as $$
  select bi.id,
         (ts_rank(to_tsvector('english', l.title || ' ' || coalesce(l.brand,'') || ' ' || coalesce(l.product_key,'')), plainto_tsquery('english', bi.query))
          + case when bi.product_key is not null and bi.product_key = l.product_key then 1 when l.product_key = any(bi.alternative_keys) then 0.5 else 0 end)::real
    from public.listings l
    join public.buying_intents bi on bi.status = 'active' and bi.user_id <> l.seller_user_id
     and (bi.expires_at is null or bi.expires_at > now()) and (bi.category is null or bi.category = l.category)
   where l.id = p_listing
     and (bi.product_key = l.product_key or l.product_key = any(bi.alternative_keys)
          or l.search_tsv @@ plainto_tsquery('english', bi.query)
          or exists (select 1 from unnest(bi.alternatives) a where l.search_tsv @@ plainto_tsquery('english', a))
          or extensions.similarity(l.title, bi.query) > 0.25)
   limit 300;
$$;

create or replace function public.listing_candidates_for_intent(p_intent uuid)
returns table (listing_id uuid, item_id uuid, text_rank real)
language sql stable security definer set search_path = public, extensions as $$
  select l.id, null::uuid,
         (ts_rank(l.search_tsv, plainto_tsquery('english', bi.query))
          + case when bi.product_key is not null and bi.product_key = l.product_key then 1 when l.product_key = any(bi.alternative_keys) then 0.5 else 0 end)::real
    from public.buying_intents bi
    join public.listings l on l.status = 'active' and not l.flagged and l.seller_user_id <> bi.user_id and (bi.category is null or l.category = bi.category)
   where bi.id = p_intent
     and (l.product_key = bi.product_key or l.product_key = any(bi.alternative_keys)
          or l.search_tsv @@ plainto_tsquery('english', bi.query)
          or exists (select 1 from unnest(bi.alternatives) a where l.search_tsv @@ plainto_tsquery('english', a))
          or extensions.similarity(l.title, bi.query) > 0.25)
  union all
  select null::uuid, i.id,
         (case when bi.product_key is not null and bi.product_key = i.product_key then 1 else 0 end + extensions.similarity(i.title, bi.query))::real
    from public.buying_intents bi
    join public.inventory_items i on i.visibility = 'discoverable' and not i.never_sell and i.user_id <> bi.user_id and i.archived_at is null
     and (bi.category is null or i.category = bi.category)
   where bi.id = p_intent and (i.product_key = bi.product_key or extensions.similarity(i.title, bi.query) > 0.3)
  limit 300;
$$;

create or replace function public.intent_candidates_for_item(p_item uuid)
returns table (intent_id uuid, text_rank real)
language sql stable security definer set search_path = public, extensions as $$
  select bi.id, (case when bi.product_key is not null and bi.product_key = i.product_key then 1 else 0 end + extensions.similarity(i.title, bi.query))::real
    from public.inventory_items i
    join public.buying_intents bi on bi.status = 'active' and bi.user_id <> i.user_id
     and (bi.expires_at is null or bi.expires_at > now()) and (bi.category is null or bi.category = i.category)
   where i.id = p_item and i.visibility = 'discoverable' and not i.never_sell and i.archived_at is null
     and (bi.product_key = i.product_key or extensions.similarity(i.title, bi.query) > 0.3)
   limit 100;
$$;

-- ───────────── demand intelligence ─────────────
-- Budget ranges appear only with 5+ distinct buyers and are rounded to $25, so no individual's budget can be inferred.
create or replace function public.demand_intel(p_keys text[] default null, p_category text default null)
returns table (product_key text, label text, category text, buyers int, low_cents bigint, high_cents bigint, sellers int, sold_30d int, avg_days_to_sell numeric, new_buyers_7d int)
language sql stable security definer set search_path = public as $$
  with d as (
    select coalesce(bi.product_key, lower(bi.title)) k, min(bi.title) label, min(bi.category) cat, count(distinct bi.user_id)::int buyers,
           percentile_cont(0.25) within group (order by ip.max_total_cents) p25, percentile_cont(0.75) within group (order by ip.max_total_cents) p75,
           (count(distinct bi.user_id) filter (where bi.created_at > now() - interval '7 days'))::int fresh
      from public.buying_intents bi join public.intent_private ip on ip.intent_id = bi.id
     where bi.status = 'active' and bi.is_public_demand and (bi.expires_at is null or bi.expires_at > now())
       and (p_category is null or bi.category = p_category) and (p_keys is null or bi.product_key = any(p_keys))
     group by 1
  )
  select d.k, d.label, d.cat, d.buyers,
         case when d.buyers >= 5 then (floor(d.p25 / 2500) * 2500)::bigint end,
         case when d.buyers >= 5 then (ceil(d.p75 / 2500) * 2500)::bigint end,
         (select count(*)::int from public.listings l where l.product_key = d.k and l.status = 'active'),
         (select count(*)::int from public.listings l where l.product_key = d.k and l.sold_at > now() - interval '30 days'),
         (select case when count(*) >= 3 then round(avg(extract(epoch from l.sold_at - l.published_at) / 86400)::numeric, 1) end
            from public.listings l where l.product_key = d.k and l.sold_at is not null and l.published_at is not null),
         d.fresh
    from d order by d.buyers desc, d.fresh desc limit 60;
$$;

do $$
declare f text;
begin
  foreach f in array array['outstanding_commitments(uuid)','refund_spend(uuid)','intent_candidates_for_item(uuid)','demand_intel(text[],text)',
    'reserve_spend(uuid,bigint,uuid,uuid,text,boolean,int)','intent_candidates_for_listing(uuid)','listing_candidates_for_intent(uuid)'] loop
    execute 'revoke execute on function public.' || f || ' from public, anon, authenticated';
    execute 'grant execute on function public.' || f || ' to service_role';
  end loop;
end $$;

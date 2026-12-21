-- Exchange — state machines, atomic reservations, provisioning, RLS.

-- ───────────────────────────── state machines ─────────────────────────────
create table public.state_transitions (
  machine text not null,
  from_state text not null,
  to_state text not null,
  primary key (machine, from_state, to_state)
);

insert into public.state_transitions (machine, from_state, to_state)
select 'mission', f, t from (values
  ('DRAFT','ACTIVE'),('DRAFT','CANCELED'),
  ('ACTIVE','SEARCHING'),('ACTIVE','NEGOTIATING'),('ACTIVE','AWAITING_APPROVAL'),('ACTIVE','EXECUTING'),('ACTIVE','COMPLETED'),('ACTIVE','PAUSED'),('ACTIVE','EXPIRED'),('ACTIVE','CANCELED'),('ACTIVE','FAILED'),
  ('SEARCHING','ACTIVE'),('SEARCHING','NEGOTIATING'),('SEARCHING','AWAITING_APPROVAL'),('SEARCHING','EXECUTING'),('SEARCHING','COMPLETED'),('SEARCHING','PAUSED'),('SEARCHING','EXPIRED'),('SEARCHING','CANCELED'),('SEARCHING','FAILED'),
  ('NEGOTIATING','ACTIVE'),('NEGOTIATING','SEARCHING'),('NEGOTIATING','AWAITING_APPROVAL'),('NEGOTIATING','EXECUTING'),('NEGOTIATING','COMPLETED'),('NEGOTIATING','PAUSED'),('NEGOTIATING','EXPIRED'),('NEGOTIATING','CANCELED'),('NEGOTIATING','FAILED'),
  ('AWAITING_APPROVAL','ACTIVE'),('AWAITING_APPROVAL','SEARCHING'),('AWAITING_APPROVAL','NEGOTIATING'),('AWAITING_APPROVAL','EXECUTING'),('AWAITING_APPROVAL','PAUSED'),('AWAITING_APPROVAL','EXPIRED'),('AWAITING_APPROVAL','CANCELED'),('AWAITING_APPROVAL','COMPLETED'),
  ('EXECUTING','COMPLETED'),('EXECUTING','FAILED'),('EXECUTING','ACTIVE'),('EXECUTING','SEARCHING'),('EXECUTING','NEGOTIATING'),('EXECUTING','AWAITING_APPROVAL'),
  ('PAUSED','ACTIVE'),('PAUSED','SEARCHING'),('PAUSED','NEGOTIATING'),('PAUSED','CANCELED'),('PAUSED','EXPIRED')
) v(f,t);

insert into public.state_transitions (machine, from_state, to_state)
select 'negotiation', f, t from (values
  ('INITIATED','ACTIVE'),('INITIATED','OFFER_PENDING'),('INITIATED','REJECTED'),('INITIATED','WITHDRAWN'),('INITIATED','EXPIRED'),('INITIATED','CANCELED'),
  ('ACTIVE','OFFER_PENDING'),('ACTIVE','CONDITIONALLY_ACCEPTED'),('ACTIVE','ACCEPTED'),('ACTIVE','REJECTED'),('ACTIVE','WITHDRAWN'),('ACTIVE','EXPIRED'),('ACTIVE','CANCELED'),
  ('OFFER_PENDING','ACTIVE'),('OFFER_PENDING','CONDITIONALLY_ACCEPTED'),('OFFER_PENDING','ACCEPTED'),('OFFER_PENDING','REJECTED'),('OFFER_PENDING','WITHDRAWN'),('OFFER_PENDING','EXPIRED'),('OFFER_PENDING','CANCELED'),
  ('CONDITIONALLY_ACCEPTED','ACTIVE'),('CONDITIONALLY_ACCEPTED','ACCEPTED'),('CONDITIONALLY_ACCEPTED','REJECTED'),('CONDITIONALLY_ACCEPTED','WITHDRAWN'),('CONDITIONALLY_ACCEPTED','EXPIRED'),('CONDITIONALLY_ACCEPTED','CANCELED'),
  ('ACCEPTED','CANCELED')
) v(f,t);

insert into public.state_transitions (machine, from_state, to_state)
select 'transaction', f, t from (values
  ('PENDING_AUTHORIZATION','PENDING_PAYMENT'),('PENDING_AUTHORIZATION','CANCELED'),
  ('PENDING_PAYMENT','PAYMENT_AUTHENTICATION_REQUIRED'),('PENDING_PAYMENT','PAID'),('PENDING_PAYMENT','CANCELED'),
  ('PAYMENT_AUTHENTICATION_REQUIRED','PENDING_PAYMENT'),('PAYMENT_AUTHENTICATION_REQUIRED','PAID'),('PAYMENT_AUTHENTICATION_REQUIRED','CANCELED'),
  ('PAID','AWAITING_FULFILLMENT'),('PAID','REFUNDED'),('PAID','DISPUTED'),('PAID','CANCELED'),
  ('AWAITING_FULFILLMENT','SHIPPED'),('AWAITING_FULFILLMENT','DELIVERED'),('AWAITING_FULFILLMENT','REFUNDED'),('AWAITING_FULFILLMENT','DISPUTED'),('AWAITING_FULFILLMENT','CANCELED'),
  ('SHIPPED','DELIVERED'),('SHIPPED','DISPUTED'),('SHIPPED','REFUNDED'),
  ('DELIVERED','COMPLETED'),('DELIVERED','DISPUTED'),('DELIVERED','REFUNDED'),
  ('COMPLETED','DISPUTED'),('COMPLETED','REFUNDED'),
  ('DISPUTED','COMPLETED'),('DISPUTED','REFUNDED'),('DISPUTED','DELIVERED')
) v(f,t);

create or replace function public.enforce_state_transition() returns trigger
language plpgsql as $$
declare
  v_machine text := tg_argv[0];
begin
  if new.status is distinct from old.status then
    if not exists (
      select 1 from public.state_transitions s
      where s.machine = v_machine and s.from_state = old.status and s.to_state = new.status
    ) then
      raise exception 'invalid % transition: % -> %', v_machine, old.status, new.status
        using errcode = 'P0001', hint = 'state_machine';
    end if;
  end if;
  return new;
end $$;

create trigger missions_state before update of status on public.missions
  for each row execute function public.enforce_state_transition('mission');
create trigger negotiations_state before update of status on public.negotiations
  for each row execute function public.enforce_state_transition('negotiation');
create trigger transactions_state before update of status on public.transactions
  for each row execute function public.enforce_state_transition('transaction');

-- Agreed terms are immutable once a negotiation is accepted.
create or replace function public.freeze_accepted_negotiation() returns trigger
language plpgsql as $$
begin
  if old.status = 'ACCEPTED' and (new.agreed_cents is distinct from old.agreed_cents
      or new.agreed_terms is distinct from old.agreed_terms) then
    raise exception 'agreed terms are immutable' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger negotiations_freeze before update on public.negotiations
  for each row execute function public.freeze_accepted_negotiation();

-- ───────────────────────────── provisioning ─────────────────────────────
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_name text;
  v_first text;
  v_handle text;
begin
  v_name := coalesce(nullif(new.raw_user_meta_data->>'full_name',''), nullif(new.raw_user_meta_data->>'name',''), split_part(new.email,'@',1));
  v_first := split_part(v_name,' ',1);
  v_handle := lower(regexp_replace(split_part(new.email,'@',1), '[^a-zA-Z0-9]', '', 'g')) || substr(replace(new.id::text,'-',''),1,4);

  insert into public.profiles (id, display_name, handle, is_seeded)
  values (new.id, v_name, v_handle, coalesce((new.raw_user_meta_data->>'seeded')::boolean, false))
  on conflict (id) do nothing;

  insert into public.agents (user_id, handle, name, is_seeded)
  values (new.id, 'agt_' || substr(replace(gen_random_uuid()::text,'-',''),1,10), initcap(v_first) || '''s agent',
          coalesce((new.raw_user_meta_data->>'seeded')::boolean, false))
  on conflict do nothing;

  insert into public.agent_permissions (user_id) values (new.id) on conflict do nothing;
  insert into public.fulfillment_preferences (user_id) values (new.id) on conflict do nothing;
  insert into public.ai_provider_connections (user_id, provider, label, status, is_default)
  values (new.id, 'platform', 'Platform AI', 'active', true);
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ───────────────────────────── atomic spending reservations ─────────────────────────────
-- Serialised per user with an advisory lock so concurrent missions can never
-- jointly exceed a shared budget. Limits include price + shipping + tax + fees
-- (callers pass the all-in amount).
create or replace function public.reserve_spend(
  p_user uuid,
  p_amount bigint,
  p_mission uuid,
  p_negotiation uuid,
  p_idempotency_key text,
  p_enforce_limits boolean,
  p_ttl_minutes int default 30
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  perms public.agent_permissions;
  existing public.spending_reservations;
  v_day bigint; v_week bigint; v_month bigint; v_mission bigint;
  v_budget bigint;
  v_id uuid;
begin
  if p_amount <= 0 then
    return jsonb_build_object('ok', false, 'code', 'invalid_amount');
  end if;
  perform pg_advisory_xact_lock(hashtextextended('spend:' || p_user::text, 0));

  select * into existing from public.spending_reservations where idempotency_key = p_idempotency_key;
  if found then
    return jsonb_build_object('ok', existing.status in ('held','captured'), 'reservation_id', existing.id, 'code', 'idempotent_replay', 'status', existing.status);
  end if;

  select * into perms from public.agent_permissions where user_id = p_user;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'no_permissions');
  end if;

  if perms.purchasing_paused_until is not null and perms.purchasing_paused_until > now() then
    return jsonb_build_object('ok', false, 'code', 'purchasing_paused');
  end if;

  if p_mission is not null then
    select budget_cents into v_budget from public.missions where id = p_mission and user_id = p_user;
    if v_budget is not null then
      select coalesce(sum(amount_cents),0) into v_mission from public.spending_reservations
        where mission_id = p_mission and status in ('held','captured');
      if v_mission + p_amount > v_budget then
        return jsonb_build_object('ok', false, 'code', 'mission_budget_exceeded', 'remaining_cents', greatest(v_budget - v_mission, 0));
      end if;
    end if;
  end if;

  if p_enforce_limits then
    if p_amount > perms.max_per_transaction_cents then
      return jsonb_build_object('ok', false, 'code', 'per_transaction_limit');
    end if;
    select
      coalesce(sum(amount_cents) filter (where created_at >= date_trunc('day', now())), 0),
      coalesce(sum(amount_cents) filter (where created_at >= date_trunc('week', now())), 0),
      coalesce(sum(amount_cents) filter (where created_at >= date_trunc('month', now())), 0)
    into v_day, v_week, v_month
    from public.spending_reservations
    where user_id = p_user and status in ('held','captured') and created_at >= date_trunc('month', now()) - interval '7 days';
    if v_day + p_amount > perms.daily_limit_cents then
      return jsonb_build_object('ok', false, 'code', 'daily_limit');
    end if;
    if v_week + p_amount > perms.weekly_limit_cents then
      return jsonb_build_object('ok', false, 'code', 'weekly_limit');
    end if;
    if v_month + p_amount > perms.monthly_limit_cents then
      return jsonb_build_object('ok', false, 'code', 'monthly_limit');
    end if;
  end if;

  insert into public.spending_reservations (user_id, mission_id, negotiation_id, amount_cents, status, user_approved, idempotency_key, expires_at)
  values (p_user, p_mission, p_negotiation, p_amount, 'held', not p_enforce_limits, p_idempotency_key, now() + make_interval(mins => p_ttl_minutes))
  returning id into v_id;

  return jsonb_build_object('ok', true, 'reservation_id', v_id, 'code', 'reserved');
end $$;

create or replace function public.settle_spend(p_reservation uuid, p_status text, p_transaction uuid default null)
returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if p_status not in ('captured','released','expired') then
    raise exception 'invalid settle status %', p_status;
  end if;
  update public.spending_reservations
     set status = p_status,
         transaction_id = coalesce(p_transaction, transaction_id),
         expires_at = case when p_status = 'captured' then 'infinity'::timestamptz else expires_at end
   where id = p_reservation
     and status = 'held';
  return found;
end $$;

-- ───────────────────────────── atomic inventory reservations ─────────────────────────────
create or replace function public.reserve_listing(p_listing uuid, p_negotiation uuid, p_buyer uuid, p_ttl_minutes int default 30)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  l public.listings;
  v_id uuid;
begin
  select * into l from public.listings where id = p_listing for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'listing_not_found');
  end if;
  if l.seller_user_id = p_buyer then
    return jsonb_build_object('ok', false, 'code', 'self_dealing');
  end if;
  -- expire stale holds first
  update public.reservations set status = 'expired'
   where listing_id = p_listing and status = 'held' and expires_at < now();
  if l.status = 'reserved' and not exists (select 1 from public.reservations where listing_id = p_listing and status in ('held','committed')) then
    update public.listings set status = 'active' where id = p_listing;
    l.status := 'active';
  end if;
  if l.status <> 'active' then
    return jsonb_build_object('ok', false, 'code', 'listing_unavailable', 'status', l.status);
  end if;
  begin
    insert into public.reservations (listing_id, negotiation_id, buyer_user_id, status, expires_at)
    values (p_listing, p_negotiation, p_buyer, 'held', now() + make_interval(mins => p_ttl_minutes))
    returning id into v_id;
  exception when unique_violation then
    return jsonb_build_object('ok', false, 'code', 'already_reserved');
  end;
  update public.listings set status = 'reserved' where id = p_listing;
  return jsonb_build_object('ok', true, 'reservation_id', v_id);
end $$;

create or replace function public.release_listing(p_reservation uuid, p_reason text default 'released')
returns boolean
language plpgsql security definer set search_path = public as $$
declare r public.reservations;
begin
  update public.reservations set status = case when p_reason = 'expired' then 'expired' else 'released' end
   where id = p_reservation and status in ('held','committed')
  returning * into r;
  if not found then return false; end if;
  update public.listings set status = 'active'
   where id = r.listing_id and status = 'reserved'
     and not exists (select 1 from public.reservations where listing_id = r.listing_id and status in ('held','committed'));
  return true;
end $$;

create or replace function public.commit_listing(p_reservation uuid)
returns boolean
language plpgsql security definer set search_path = public as $$
declare r public.reservations;
begin
  update public.reservations set status = 'committed', expires_at = 'infinity'
   where id = p_reservation and status = 'held' and expires_at >= now()
  returning * into r;
  if not found then return false; end if;
  update public.listings set status = 'sold', sold_at = now() where id = r.listing_id;
  update public.inventory_items set visibility = 'private', archived_at = now()
   where id = (select item_id from public.listings where id = r.listing_id);
  return true;
end $$;

-- ───────────────────────────── event queue ─────────────────────────────
create or replace function public.claim_events(p_limit int, p_worker text)
returns setof public.event_queue
language plpgsql security definer set search_path = public as $$
begin
  -- recover events whose worker died
  update public.event_queue set status = 'pending', locked_at = null, locked_by = null
   where status = 'processing' and locked_at < now() - interval '2 minutes';
  return query
  update public.event_queue q set status = 'processing', locked_at = now(), locked_by = p_worker, attempts = q.attempts + 1
   where q.id in (
     select id from public.event_queue
      where status = 'pending' and run_at <= now()
      order by run_at, id
      limit p_limit
      for update skip locked)
  returning q.*;
end $$;

-- ───────────────────────────── rate limiting ─────────────────────────────
create or replace function public.rate_limit_hit(p_key text, p_window_seconds int, p_max int)
returns boolean
language plpgsql security definer set search_path = public as $$
declare v_hits int;
begin
  insert into public.rate_limits as r (key, window_start, hits) values (p_key, now(), 1)
  on conflict (key) do update set
    hits = case when r.window_start < now() - make_interval(secs => p_window_seconds) then 1 else r.hits + 1 end,
    window_start = case when r.window_start < now() - make_interval(secs => p_window_seconds) then now() else r.window_start end
  returning hits into v_hits;
  return v_hits <= p_max;
end $$;

-- ───────────────────────────── privacy-preserving compatibility ─────────────────────────────
-- Answers "is a negotiation potentially worthwhile?" without disclosing either
-- side's reservation price. Only a coarse band leaves this function.
create or replace function public.compatibility_band(p_intent uuid, p_listing uuid)
returns text
language plpgsql security definer set search_path = public as $$
declare
  v_max bigint; v_min bigint; v_ask bigint;
begin
  select max_total_cents into v_max from public.intent_private where intent_id = p_intent;
  select lp.min_price_cents, l.price_cents into v_min, v_ask
    from public.listings l left join public.listing_private lp on lp.listing_id = l.id where l.id = p_listing;
  if v_max is null or v_ask is null then return 'possible'; end if;
  v_min := coalesce(v_min, v_ask);
  if v_max >= v_ask then return 'likely'; end if;
  if v_max >= v_min then return 'likely'; end if;
  if v_max >= (v_min * 0.93)::bigint then return 'possible'; end if;
  return 'unlikely';
end $$;

-- ───────────────────────────── public aggregated demand ─────────────────────────────
create or replace function public.demand_summary(p_category text default null)
returns table (
  category text, product_key text, label text, agents int, newest timestamptz,
  regions text[], pickup_ok int, ship_ok int
)
language sql security definer set search_path = public stable as $$
  select bi.category,
         coalesce(bi.product_key, lower(bi.title)) as product_key,
         min(bi.title) as label,
         count(distinct bi.user_id)::int as agents,
         max(bi.created_at) as newest,
         array_remove(array_agg(distinct bi.region), null) as regions,
         count(*) filter (where bi.delivery in ('pickup','either'))::int as pickup_ok,
         count(*) filter (where bi.delivery in ('ship','either'))::int as ship_ok
    from public.buying_intents bi
   where bi.status = 'active' and bi.is_public_demand
     and (bi.expires_at is null or bi.expires_at > now())
     and (p_category is null or bi.category = p_category)
   group by 1, 2
   order by agents desc, newest desc
   limit 60;
$$;

-- ───────────────────────────── RLS ─────────────────────────────
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
    -- All writes go through the server; the browser only reads (RLS-scoped).
    execute format('revoke insert, update, delete, truncate on public.%I from anon, authenticated', t);
  end loop;
end $$;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role in ('admin','support'));
$$;

create policy own_profile on public.profiles for select using (id = auth.uid());
create policy own_agent on public.agents for select using (user_id = auth.uid());
create policy own_prefs on public.agent_preferences for select using (user_id = auth.uid());
create policy own_perms on public.agent_permissions for select using (user_id = auth.uid());
create policy own_perm_changes on public.permission_changes for select using (user_id = auth.uid());
create policy own_ai on public.ai_provider_connections for select using (user_id = auth.uid());
create policy own_ext on public.external_agent_credentials for select using (user_id = auth.uid());
create policy own_addr on public.user_addresses for select using (user_id = auth.uid());
create policy own_fprefs on public.fulfillment_preferences for select using (user_id = auth.uid());
create policy own_pm on public.payment_methods for select using (user_id = auth.uid());
create policy own_po on public.payout_accounts for select using (user_id = auth.uid());
create policy public_categories on public.categories for select using (true);
create policy own_inventory on public.inventory_items for select using (user_id = auth.uid());
create policy media_visible on public.inventory_media for select using (
  user_id = auth.uid() or exists (
    select 1 from public.listings l where l.item_id = inventory_media.item_id and l.status in ('active','reserved','sold')));
create policy listings_visible on public.listings for select using (
  status in ('active','reserved','sold') or seller_user_id = auth.uid());
create policy own_listing_private on public.listing_private for select using (seller_user_id = auth.uid());
create policy own_missions on public.missions for select using (user_id = auth.uid());
create policy own_intents on public.buying_intents for select using (user_id = auth.uid());
create policy own_intent_private on public.intent_private for select using (user_id = auth.uid());
create policy own_matches on public.matches for select using (buyer_user_id = auth.uid() or seller_user_id = auth.uid());
create policy party_negotiations on public.negotiations for select using (buyer_user_id = auth.uid() or seller_user_id = auth.uid());
create policy party_offers on public.offers for select using (exists (
  select 1 from public.negotiations n where n.id = offers.negotiation_id and (n.buyer_user_id = auth.uid() or n.seller_user_id = auth.uid())));
create policy party_messages on public.negotiation_messages for select using (exists (
  select 1 from public.negotiations n where n.id = negotiation_messages.negotiation_id and (n.buyer_user_id = auth.uid() or n.seller_user_id = auth.uid())));
create policy party_reservations on public.reservations for select using (buyer_user_id = auth.uid() or exists (
  select 1 from public.listings l where l.id = reservations.listing_id and l.seller_user_id = auth.uid()));
create policy own_budgets on public.spending_budgets for select using (user_id = auth.uid());
create policy own_spend on public.spending_reservations for select using (user_id = auth.uid());
create policy own_approvals on public.approvals for select using (user_id = auth.uid());
create policy party_tx on public.transactions for select using (buyer_user_id = auth.uid() or seller_user_id = auth.uid());
create policy own_payments on public.payments for select using (user_id = auth.uid());
create policy own_payouts on public.payouts for select using (user_id = auth.uid());
create policy party_shipments on public.shipments for select using (exists (
  select 1 from public.transactions t where t.id = shipments.transaction_id and (t.buyer_user_id = auth.uid() or t.seller_user_id = auth.uid())));
create policy party_labels on public.shipping_labels for select using (exists (
  select 1 from public.shipments s join public.transactions t on t.id = s.transaction_id
   where s.id = shipping_labels.shipment_id and (t.buyer_user_id = auth.uid() or t.seller_user_id = auth.uid())));
create policy party_returns on public.returns for select using (exists (
  select 1 from public.transactions t where t.id = returns.transaction_id and (t.buyer_user_id = auth.uid() or t.seller_user_id = auth.uid())));
create policy party_disputes on public.disputes for select using (exists (
  select 1 from public.transactions t where t.id = disputes.transaction_id and (t.buyer_user_id = auth.uid() or t.seller_user_id = auth.uid())));
create policy public_reviews on public.reviews for select using (true);
create policy party_trade_legs on public.trade_legs for select using (giver_user_id = auth.uid() or receiver_user_id = auth.uid());
create policy party_trade_cycles on public.trade_cycles for select using (exists (
  select 1 from public.trade_legs l where l.cycle_id = trade_cycles.id and (l.giver_user_id = auth.uid() or l.receiver_user_id = auth.uid())));
create policy own_events on public.agent_events for select using (user_id = auth.uid());
create policy own_chat on public.chat_messages for select using (user_id = auth.uid());
create policy own_notifications on public.notifications for select using (user_id = auth.uid());
create policy own_usage on public.provider_usage for select using (user_id = auth.uid());
create policy public_market on public.market_observations for select using (true);
create policy public_flags on public.feature_flags for select using (true);
-- event_queue, rate_limits, idempotency_keys, prohibited_terms, admin_audit,
-- webhook_events, state_transitions: no policies → service role only.

-- Secrets never readable from the browser, even by their owner.
revoke select on public.ai_provider_connections from anon, authenticated;
grant select (id, user_id, provider, label, model, base_url, credential_hint, status, is_default, fallback_authorized, monthly_token_budget, last_error, created_at, updated_at)
  on public.ai_provider_connections to authenticated;
revoke select on public.external_agent_credentials from anon, authenticated;
grant select (id, user_id, agent_id, name, key_prefix, scopes, last_used_at, expires_at, revoked_at, created_at)
  on public.external_agent_credentials to authenticated;
revoke select on public.agent_events from anon, authenticated;
grant select (id, user_id, agent_id, type, title, detail, tone, refs, created_at) on public.agent_events to authenticated;

-- Lock down privileged functions.
revoke execute on function public.reserve_spend(uuid,bigint,uuid,uuid,text,boolean,int) from public, anon, authenticated;
revoke execute on function public.settle_spend(uuid,text,uuid) from public, anon, authenticated;
revoke execute on function public.reserve_listing(uuid,uuid,uuid,int) from public, anon, authenticated;
revoke execute on function public.release_listing(uuid,text) from public, anon, authenticated;
revoke execute on function public.commit_listing(uuid) from public, anon, authenticated;
revoke execute on function public.claim_events(int,text) from public, anon, authenticated;
revoke execute on function public.rate_limit_hit(text,int,int) from public, anon, authenticated;
revoke execute on function public.compatibility_band(uuid,uuid) from public, anon, authenticated;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
grant execute on function public.reserve_spend(uuid,bigint,uuid,uuid,text,boolean,int) to service_role;
grant execute on function public.settle_spend(uuid,text,uuid) to service_role;
grant execute on function public.reserve_listing(uuid,uuid,uuid,int) to service_role;
grant execute on function public.release_listing(uuid,text) to service_role;
grant execute on function public.commit_listing(uuid) to service_role;
grant execute on function public.claim_events(int,text) to service_role;
grant execute on function public.rate_limit_hit(text,int,int) to service_role;
grant execute on function public.compatibility_band(uuid,uuid) to service_role;
grant execute on function public.demand_summary(text) to anon, authenticated, service_role;

-- ───────────────────────────── realtime ─────────────────────────────
alter publication supabase_realtime add table
  public.notifications, public.agent_events, public.negotiations, public.negotiation_messages,
  public.transactions, public.shipments, public.approvals, public.chat_messages, public.missions;

-- ───────────────────────────── storage ─────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('media', 'media', false, 15728640, array['image/jpeg','image/png','image/webp','image/heic','video/mp4','video/quicktime'])
on conflict (id) do nothing;
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('catalog', 'catalog', true, 10485760, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;

create policy media_owner_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'media' and (storage.foldername(name))[1] = auth.uid()::text);
create policy media_owner_select on storage.objects for select to authenticated
  using (bucket_id = 'media' and (storage.foldername(name))[1] = auth.uid()::text);
create policy media_owner_delete on storage.objects for delete to authenticated
  using (bucket_id = 'media' and (storage.foldername(name))[1] = auth.uid()::text);

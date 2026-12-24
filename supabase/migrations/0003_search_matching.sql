-- Hybrid (full-text + trigram) search and matching candidate retrieval.

create or replace function public.miles_between(lat1 double precision, lng1 double precision, lat2 double precision, lng2 double precision)
returns double precision language sql immutable as $$
  select case when lat1 is null or lat2 is null or lng1 is null or lng2 is null then null else
    3958.8 * 2 * asin(sqrt(power(sin(radians(lat2 - lat1) / 2), 2) + cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2)))
  end;
$$;

create or replace function public.search_listings(
  p_query text default null, p_category text default null, p_limit int default 40, p_offset int default 0,
  p_lat double precision default null, p_lng double precision default null, p_max_miles double precision default null,
  p_min_cents bigint default null, p_max_cents bigint default null, p_condition text[] default null
) returns table (id uuid, rank real, miles double precision)
language sql stable security definer set search_path = public, extensions as $$
  with q as (select nullif(trim(coalesce(p_query, '')), '') as text)
  select l.id,
         (case when q.text is null then 0 else
            ts_rank(l.search_tsv, websearch_to_tsquery('english', q.text)) * 2 + extensions.similarity(l.title, q.text) end)::real as rank,
         public.miles_between(p_lat, p_lng, l.lat, l.lng) as miles
    from public.listings l, q
   where l.status = 'active' and not l.flagged
     and (p_category is null or l.category = p_category)
     and (p_min_cents is null or l.price_cents >= p_min_cents)
     and (p_max_cents is null or l.price_cents <= p_max_cents)
     and (p_condition is null or l.condition = any(p_condition))
     and (q.text is null or l.search_tsv @@ websearch_to_tsquery('english', q.text) or extensions.similarity(l.title, q.text) > 0.18
          or l.title ilike '%' || q.text || '%')
     and (p_max_miles is null or l.ships or public.miles_between(p_lat, p_lng, l.lat, l.lng) <= p_max_miles)
   order by rank desc, l.published_at desc nulls last
   limit p_limit offset p_offset;
$$;

-- Candidate intents for a newly listed product (structured prefilter; TS applies hard constraints + ranking).
create or replace function public.intent_candidates_for_listing(p_listing uuid)
returns table (intent_id uuid, text_rank real)
language sql stable security definer set search_path = public, extensions as $$
  select bi.id,
         (ts_rank(to_tsvector('english', l.title || ' ' || coalesce(l.brand,'') || ' ' || coalesce(l.product_key,'')),
                  plainto_tsquery('english', bi.query))
          + case when bi.product_key is not null and bi.product_key = l.product_key then 1 else 0 end)::real
    from public.listings l
    join public.buying_intents bi on bi.status = 'active'
     and bi.user_id <> l.seller_user_id
     and (bi.expires_at is null or bi.expires_at > now())
     and (bi.category is null or bi.category = l.category)
   where l.id = p_listing
     and (bi.product_key = l.product_key
          or l.search_tsv @@ plainto_tsquery('english', bi.query)
          or extensions.similarity(l.title, bi.query) > 0.25)
   limit 300;
$$;

-- Candidate listings + discoverable inventory for a buying intent.
create or replace function public.listing_candidates_for_intent(p_intent uuid)
returns table (listing_id uuid, item_id uuid, text_rank real)
language sql stable security definer set search_path = public, extensions as $$
  select l.id, null::uuid,
         (ts_rank(l.search_tsv, plainto_tsquery('english', bi.query))
          + case when bi.product_key is not null and bi.product_key = l.product_key then 1 else 0 end)::real
    from public.buying_intents bi
    join public.listings l on l.status = 'active' and not l.flagged and l.seller_user_id <> bi.user_id
     and (bi.category is null or l.category = bi.category)
   where bi.id = p_intent
     and (l.product_key = bi.product_key
          or l.search_tsv @@ plainto_tsquery('english', bi.query)
          or extensions.similarity(l.title, bi.query) > 0.25)
  union all
  select null::uuid, i.id,
         (case when bi.product_key is not null and bi.product_key = i.product_key then 1 else 0 end
          + extensions.similarity(i.title, bi.query))::real
    from public.buying_intents bi
    join public.inventory_items i on i.visibility = 'discoverable' and i.user_id <> bi.user_id and i.archived_at is null
     and (bi.category is null or i.category = bi.category)
   where bi.id = p_intent
     and (i.product_key = bi.product_key or extensions.similarity(i.title, bi.query) > 0.3)
  limit 300;
$$;

revoke execute on function public.intent_candidates_for_listing(uuid) from public, anon, authenticated;
revoke execute on function public.listing_candidates_for_intent(uuid) from public, anon, authenticated;
grant execute on function public.intent_candidates_for_listing(uuid) to service_role;
grant execute on function public.listing_candidates_for_intent(uuid) to service_role;
grant execute on function public.search_listings(text,text,int,int,double precision,double precision,double precision,bigint,bigint,text[]) to anon, authenticated, service_role;

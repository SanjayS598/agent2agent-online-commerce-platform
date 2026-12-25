-- Amidly no longer searches, posts to or negotiates on other marketplaces, so these tables have no use.
-- No "cascade": if anything still depends on one of them, this fails instead of removing that too.
drop table if exists public.external_talk_messages;
drop table if exists public.external_talks;
drop table if exists public.external_search_cache;
drop table if exists public.external_offers;
drop table if exists public.external_postings;
drop table if exists public.marketplace_connections;

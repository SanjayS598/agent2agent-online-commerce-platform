-- Listing-level sale consent ("handle everything for me") and consolidated buyer questions.
alter table public.listing_private add column if not exists auto_sell boolean not null default false;
alter table public.negotiations add column if not exists pending_questions jsonb not null default '[]'::jsonb;
alter table public.negotiations add column if not exists inquiry_done boolean not null default false;
alter table public.negotiations add column if not exists buyer_strategy text not null default 'balanced';
alter table public.negotiations add column if not exists seller_strategy text not null default 'balanced';
alter table public.transactions add column if not exists approvals_required text[] not null default '{}';

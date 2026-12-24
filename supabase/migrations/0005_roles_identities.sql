-- Roles hardening + external sign-in identities (Sign in with ChatGPT).

-- Role changes are only possible from trusted server code (service role / migrations),
-- never through a user's own session, even if a future policy grants profile updates.
create or replace function public.guard_profile_role() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.role is distinct from old.role and coalesce(auth.role(), 'service_role') not in ('service_role') and current_user not in ('postgres', 'supabase_admin') then
    raise exception 'role changes require an administrator' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists profiles_guard_role on public.profiles;
create trigger profiles_guard_role before update of role on public.profiles for each row execute function public.guard_profile_role();
revoke execute on function public.guard_profile_role() from public, anon, authenticated;

-- Links an external OpenID Connect subject to an Exchange account.
create table if not exists public.oauth_identities (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (provider in ('chatgpt')),
  subject text not null,
  user_id uuid not null references public.profiles(id) on delete cascade,
  email text,
  created_at timestamptz not null default now(),
  last_login_at timestamptz not null default now(),
  unique (provider, subject)
);
create index if not exists oauth_identities_user on public.oauth_identities(user_id);
alter table public.oauth_identities enable row level security;
revoke all on public.oauth_identities from anon, authenticated;
drop policy if exists own_identities on public.oauth_identities;
create policy own_identities on public.oauth_identities for select using (user_id = auth.uid());
grant select on public.oauth_identities to authenticated;

-- Ends every session for a user (admin action). Service-role only.
create or replace function public.admin_sign_out_user(target uuid) returns void
language sql security definer set search_path = auth, public as $$
  delete from auth.refresh_tokens where user_id = target::text;
  delete from auth.sessions where user_id = target;
$$;
revoke execute on function public.admin_sign_out_user(uuid) from public, anon, authenticated;
grant execute on function public.admin_sign_out_user(uuid) to service_role;

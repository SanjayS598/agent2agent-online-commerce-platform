-- Admins can make other people admins, but nobody can take the role away from the site.
-- Runs as the caller (not security definer) so current_user is who is really asking.
-- The database owner can still change a role by hand, for recovery.
create or replace function public.guard_profile_role() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.role is not distinct from old.role or current_user in ('postgres', 'supabase_admin') then return new; end if;
  if current_user <> 'service_role' then
    raise exception 'role changes require an administrator' using errcode = '42501';
  end if;
  if old.role = 'admin' then
    raise exception 'an admin cannot be demoted' using errcode = '42501';
  end if;
  return new;
end $$;
revoke execute on function public.guard_profile_role() from public, anon, authenticated;

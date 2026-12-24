-- Public profiles: photo, bio and username, shown on a Marketplace-style profile page.
alter table public.profiles add column if not exists bio text check (char_length(bio) <= 300);
alter table public.profiles add column if not exists avatar_path text check (avatar_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp)$');
alter table public.profiles drop constraint if exists profiles_handle_format;
alter table public.profiles add constraint profiles_handle_format check (handle is null or handle ~ '^[a-z0-9_.]{3,24}$');
create index if not exists profiles_avatar_path_idx on public.profiles(avatar_path) where avatar_path is not null;
create index if not exists reviews_reviewee_idx on public.reviews(reviewee_user_id, created_at desc);

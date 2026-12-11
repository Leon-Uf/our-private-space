-- Username login for the two pre-created workspace accounts.
-- The browser cannot read either table; only the Edge Function's service key can.
create table if not exists public.workspace_invites (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.workspace_invites enable row level security;
revoke all on table public.workspace_invites from public, anon, authenticated;
grant all on table public.workspace_invites to service_role;

create table if not exists public.username_login_map (
  user_id uuid primary key references auth.users(id) on delete cascade,
  username text not null,
  username_key text not null,
  created_at timestamptz not null default now(),
  constraint username_login_map_username_length check (char_length(username) between 2 and 24),
  constraint username_login_map_no_whitespace check (username !~ '[[:space:][:cntrl:]]'),
  constraint username_login_map_key_matches check (username_key = lower(username))
);
create unique index if not exists username_login_map_username_key_uidx
  on public.username_login_map (username_key);
alter table public.username_login_map enable row level security;
revoke all on table public.username_login_map from public, anon, authenticated;
grant all on table public.username_login_map to service_role;

-- Add invited Auth user UUIDs to workspace_invites separately in the private project.

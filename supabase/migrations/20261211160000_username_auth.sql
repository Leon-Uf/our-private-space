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

insert into public.workspace_invites (user_id)
values
 ('6c4d479d-fd6f-493e-81f7-12fc395c25f0'::uuid),
 ('a9eb3fbc-774f-432e-84c5-b23777ee5a9f'::uuid)
on conflict (user_id) do nothing;

# Our Space · 我们的空间

A private shared space for two people, with a shared memo, message board, and shared task list.

## Stack
- React + TypeScript + Vite
- Supabase Auth, Postgres with Row Level Security (RLS), and Realtime
- Cloudflare Pages hosting

## Supabase project
- Project URL: `https://rjgmqdczmwperljsnwav.supabase.co`
- Region: Northeast Asia (Tokyo)
- Use the **publishable** API key in the browser. Never put a secret/service-role key or database password in this repository.

## Local development
1. Copy `.env.example` to `.env.local`.
2. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`.
3. Run `npm install`, then `npm run dev`.

## Create the two private accounts
In Supabase Dashboard → Authentication → Users, create two users with email and password. Keep public sign-ups disabled. Copy both user UUIDs, then run this SQL in SQL Editor (replace the example values):

```sql
insert into public.workspace_members (user_id, display_name)
values
  ('FIRST_USER_UUID', '你的昵称'),
  ('SECOND_USER_UUID', '对方昵称')
on conflict (user_id) do update
set display_name = excluded.display_name;
```

Only users listed in `public.workspace_members` can read shared workspace data due to the RLS policies. The browser app intentionally has no public sign-up form.

## Deploy with Cloudflare Pages
1. In Cloudflare Dashboard, open Workers & Pages → Create → Pages → Connect to Git.
2. Select `Leon-Uf/our-private-space`.
3. Framework preset: **Vite**; build command: `npm run build`; output directory: `dist`.
4. Add these environment variables for Production (and Preview if desired):
   - `VITE_SUPABASE_URL` = `https://rjgmqdczmwperljsnwav.supabase.co`
   - `VITE_SUPABASE_PUBLISHABLE_KEY` = your Supabase publishable key
5. Deploy. In Supabase → Authentication → URL Configuration, set the Cloudflare Pages URL as Site URL and add it to Redirect URLs.

## Current first version
- Email/password sign-in
- Shared memo with automatic save and revision capture in the database
- Message board with replies and author-only deletion
- Shared tasks with due dates and completion toggles
- Supabase Realtime subscriptions

Online presence, rich-text editing, attachments, message editing, and a visual revision-history browser are not included yet; they can be added after the first deployment is tested.

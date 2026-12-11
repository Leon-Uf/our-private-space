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

## Private accounts and username login
- Public sign-ups remain disabled. The two existing Auth users are allowlisted in `public.workspace_invites`.
- Each person verifies their existing email and uses the one-time “首次使用” activation flow with their original email/password.
- Each person then claims a unique 2–24 character username. That username is also their display name and can be changed later from the app header.
- Future sign-ins use username + password. The original email remains private in Supabase Auth for verification and account recovery.
- `public.username_login_map` and `public.workspace_invites` have RLS enabled and no browser-role table grants. Only the username-auth Edge Function uses the server-side secret key to access them.
- The Edge Function validates the user's Auth JWT for profile/claim actions and only permits pre-allowlisted account IDs. Never expose the Supabase secret/service-role key in the browser or repository.

## Deploy with Cloudflare Pages
1. In Cloudflare Dashboard, open Workers & Pages → Create → Pages → Connect to Git.
2. Select `Leon-Uf/our-private-space`.
3. Framework preset: **Vite**; build command: `npm run build`; output directory: `dist`.
4. Add these environment variables for Production (and Preview if desired):
   - `VITE_SUPABASE_URL` = `https://rjgmqdczmwperljsnwav.supabase.co`
   - `VITE_SUPABASE_PUBLISHABLE_KEY` = your Supabase publishable key
5. Deploy. In Supabase → Authentication → URL Configuration, set the Cloudflare Pages URL as Site URL and add it to Redirect URLs.

## Current first version
- Username/password sign-in (one-time email/password activation for existing accounts)
- Shared memo with automatic save and revision capture in the database
- Message board with replies and author-only deletion
- Shared tasks with due dates and completion toggles
- Supabase Realtime subscriptions

Online presence, rich-text editing, attachments, message editing, and a visual revision-history browser are not included yet; they can be added after the first deployment is tested.

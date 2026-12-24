# Tidy

Tidy is a deliberately simple, private lists-and-items web app. Sign up with an email and password, make a list, add what matters, and tick things off. Open items stay on top in the order you added them; finished items move below them and out of the way.

Built with **React 19 + Vite + TypeScript** on the front end and **Supabase (Auth + Postgres with Row Level Security)** on the back end, configured for **Vercel**.

## Live app

> **Deployment status:** not deployed from this workspace yet. Add the public HTTPS URL here once the Vercel deployment is live:
>
> `https://<your-deployment>.vercel.app`

See [Deploy to Vercel](#deploy-to-vercel) for the exact steps.

## What it does

- **Accounts:** email + password sign-up, login and logout. Sessions persist across refreshes, and a saved login works from another browser or device.
- **Lists:** create, rename and delete (with a confirmation dialog). Counts show how many open items each list has.
- **Items:** add, edit, delete, and mark done/undone. Done items look visibly different and always sit in a separate **Done** section below **To do**.
- **Private by default:** every list and item is readable and writable only by its owner. Protection lives in Postgres Row Level Security, not just in the UI, so edited URLs and hand-crafted REST calls are refused too.
- **Clear feedback:** inline validation, friendly auth errors (wrong credentials, duplicate email, empty fields), load/retry states and accessible toast messages.
- **Works everywhere:** two-pane layout on desktop, single-pane layout on phones, full keyboard support, native `<dialog>` confirmation, reduced-motion support, and bundled fonts (no third-party font CDN).
- **Deliberately small:** no projects, tags, nested lists, settings pages or onboarding tutorials to learn.

## Stack

| Layer | Choice |
| --- | --- |
| UI | React 19, React Router 7, TypeScript 5.9 |
| Build | Vite 8 |
| Fonts | `@fontsource-variable/fraunces` + `@fontsource-variable/dm-sans` (self-hosted) |
| Auth + data | Supabase Auth (email/password) + Supabase Postgres + PostgREST |
| Hosting | Vercel (static Vite build + one serverless function + daily cron) |
| Tests | Vitest + Testing Library (unit/component), Playwright (live E2E) |

## Project layout

```text
api/keepalive.ts               Vercel cron handler → Supabase keepalive RPC
public/                        favicon and other static files
src/
  components/                  layouts, sidebar, item row, dialog, route guards
  context/                     Auth, Lists (data layer) and Toast providers
  lib/                         env, supabase client, validation, error mapping
  pages/                       Login, Signup, Home, List
  styles.css                   all styling (responsive + reduced motion)
supabase/migrations/0001_init.sql   schema, RLS, grants, keepalive RPC
tests/unit/                    Vitest + Testing Library tests and fake Supabase
tests/e2e/                     Playwright specs for live UI, isolation, deployment
vercel.json                    SPA rewrite, CSP/security headers, daily cron
```

## Run locally

### 1. Create a Supabase project

1. Create a project at [supabase.com](https://supabase.com) (the free tier is enough).
2. Apply the migration in [`supabase/migrations/0001_init.sql`](supabase/migrations/0001_init.sql):
   - easiest: open **SQL Editor** in the Supabase dashboard, paste the file and run it; or
   - with the Supabase CLI: `supabase link --project-ref <ref>` then `supabase db push`.
3. Configure **Authentication → Providers → Email**:
   - keep **Email** enabled; turn **Confirm email** **off** (`mailer_autoconfirm: true`) so new accounts get a session immediately;
   - set the minimum password length to **8** (`password_min_length: 8`);
   - disable anonymous sign-ins.
4. Under **Authentication → URL Configuration**, set **Site URL** to your final app URL (for local-only work, `http://localhost:5173`). Email confirmation and OAuth are not used, so no extra redirect URLs are required.
5. Under **Project Settings → API**, copy:
   - the **Project URL**;
   - the **anon / publishable key** (never the `service_role` / secret key).

> The migration is required — the app's tables, Row Level Security policies, column-level grants and the `public.keepalive()` function all live there. The migration ends with `notify pgrst, 'reload schema'` so the RPC is visible to PostgREST immediately.

### 2. Environment variables

Copy `.env.example` to `.env.local` and fill in the two values:

```bash
VITE_SUPABASE_URL=https://<project-ref>.supabase.co
VITE_SUPABASE_ANON_KEY=<anon-or-publishable-key>
```

Both values are client-side configuration. Vite inlines anything starting with `VITE_` into the browser bundle, so **never** put a `service_role` or secret key in a `VITE_` variable. `.env.local` and all `.env.*` files (except `.env.example`) are git-ignored.

The serverless keep-alive function reads `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` and falls back to `SUPABASE_URL` / `SUPABASE_ANON_KEY` if you prefer unprefixed names in Vercel.

### 3. Install and run

Requires Node **22.12 or newer** (developed on Node 26) and npm.

```bash
npm install
npm run dev
```

Open <http://localhost:5173>. Create an account, make a list, add an item and tick it off.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Vite dev server at <http://localhost:5173> |
| `npm run build` | Type-check, then build the production bundle into `dist/` |
| `npm run preview` | Serve the production build locally (port 4173) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Run all Vitest unit/component tests once |
| `npm run test:watch` | Vitest in watch mode |
| `npm run test:e2e` | Playwright E2E against a live deployment or local preview |
| `npm run test:e2e:ui` | Playwright interactive UI mode |

## Tests

### Unit and component tests (`npm test`)

Runs 81 tests across 6 files, entirely offline:

- `validation.test.ts` — email, password, list-name and item-text rules.
- `authErrors.test.ts` — friendlier auth error mapping, safe post-login redirects, data error mapping.
- `lists.test.ts` — ordering, open/done splitting, counts, normalisation.
- `keepalive.test.ts` — cron handler methods, env fallbacks, headers, upstream failures.
- `auth.test.tsx` — guards and redirects for signed-out visitors, login/signup validation, wrong credentials, duplicate signup + login link, session restore on refresh, cross-browser login, resilient logout.
- `lists-ui.test.tsx` — list/item CRUD, open counts, done ordering and undo, list rename/delete confirmation, load errors with retry, rejected/rejected-promise handling (optimistic rollback, controls re-enabled, focus restored), two-user separation, logout + account switch, and a full first-time sign-up → list → item → tick flow.

The UI tests render the real `<App />` against an in-memory fake Supabase client (`tests/unit/fakeSupabase.ts`) that enforces ownership like the real RLS policies, so isolation and failure paths are exercised deterministically without a network. The real database policies are verified separately by the Playwright isolation spec below.

### End-to-end tests (`npm run test:e2e`)

Playwright tests run real Chromium against the real app and a real Supabase project. They need:

- `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in `.env.local` (or the environment);
- the migration applied and email confirmation turned off (same setup as local development);
- for the first run, a browser binary: `npx playwright install chromium`.

Run against a local production build (the Playwright config starts `npm run preview` for you):

```bash
npm run test:e2e
```

Run against the deployed site (recommended before announcing a URL):

```powershell
# PowerShell
$env:E2E_BASE_URL = 'https://<your-deployment>.vercel.app'
npm run test:e2e
```

```bash
# bash / zsh
E2E_BASE_URL='https://<your-deployment>.vercel.app' npm run test:e2e
```

What is covered:

- **`core.spec.ts`** — signed-out redirects; sign-up validation; first list and items; ticking an item (done section, ordering, counts); refresh persistence; a second signed-out browser logging in and seeing the same data; logout; wrong credentials, invalid input and duplicate signup; signed-in users skipping auth pages; edit/undo/rename/delete-item/delete-list with cancel + confirmation, all persisted.
- **`mobile.spec.ts`** — Pixel 7 viewport: sign-up, create list (sidebar hides, list fills screen), add/tick items, back to index, no horizontal overflow, refresh persistence.
- **`isolation.spec.ts`** — direct PostgREST calls bypassing the UI: anonymous access to `lists`/`items` is denied while `rpc/keepalive` works; a second user cannot read, update, delete or inject items into the first user's data; ownership columns cannot be set on insert or changed on update; moving items between lists is refused; a first user's data stays intact; the second user gets a not-found state at the first user's list URL. The migration's column grants, composite foreign key and RLS are what make these pass.
- **`deployment.spec.ts`** — runs only when `E2E_BASE_URL` is set: checks the SPA deep-link rewrite, the security headers/CSP from `vercel.json`, a 404 for unknown `/api/*` paths, and that `/api/keepalive` returns `200 {"ok":true,…}` while other methods return `405`.

Notes:

- Test accounts are created through the public sign-up endpoint with unique `tidy-…@example.com` addresses. They are not deleted afterwards because that needs a service-role key, which this project does not use. Use a dedicated Supabase project for E2E runs if that matters, and clean up accounts in the dashboard occasionally.
- The Playwright config loads `.env.local` automatically.

## Deploy to Vercel

1. Put this folder in a Git repository (GitHub/GitLab/Bitbucket) or deploy with the Vercel CLI.
2. In Vercel, **Add New → Project** and import the repository. Vite is auto-detected; the settings in `vercel.json` are:
   - build command `npm run build`, output directory `dist`;
   - SPA rewrite for every path except `/api/*`;
   - security headers with a strict Content-Security-Policy;
   - cron job `GET /api/keepalive` daily at `0 12 * * *`.
3. Add environment variables for **Production**, **Preview** and **Development**:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
   (Optionally `SUPABASE_URL` / `SUPABASE_ANON_KEY` for the function only; the `VITE_` names are used if present.)

   `VITE_*` values are baked in at build time, so redeploy after changing them.
4. Deploy. Vercel gives you an `https://<project>.vercel.app` URL. Copy the deployment URL back into Supabase **Authentication → URL Configuration → Site URL** (and optionally the redirect allow list).
5. Make sure the production deployment is publicly reachable (no Vercel Deployment Protection / login wall) so visitors can use the app without a Vercel account.
6. Verify the deployment:
   - `curl https://<deployment>/api/keepalive` returns `{"ok":true,"checkedAt":"…"}`;
   - `curl -I https://<deployment>/` shows the CSP and security headers;
   - open the site, sign up, create a list and tick an item on desktop and a phone;
   - run the Playwright suite with `E2E_BASE_URL` set, as shown above.

### Why is there a keep-alive?

Free Supabase projects pause after **7 days without activity**. Vercel's daily cron calls `/api/keepalive`, which makes a real (but tiny) Postgres query so the project is never idle for a week.

- `api/keepalive.ts` handles `GET` only (other methods get `405` + `Allow: GET`), sets `Cache-Control: no-store`, and `POST`s `{}` to `${SUPABASE_URL}/rest/v1/rpc/keepalive` with the **public anon key**.
- For legacy JWT anon keys (starting with `eyJ`) it also sends `Authorization: Bearer <anon-key>`; for newer opaque publishable keys only the `apikey` header is sent.
- `public.keepalive()` is defined in the migration: it is `stable`, `security invoker`, uses `search_path = ''`, returns `true`, exposes no data, and is executable only by `anon` (revoked from `PUBLIC`). The `anon` role has **zero privileges on the `lists` and `items` tables**, so this RPC is the only thing it can call.
- Responses: `200 {"ok":true,"checkedAt":"…"}` on success, `405` for non-GET, `502` if Supabase rejects/fails, `503` if env vars are missing.

If you use a different scheduler, send a `GET` to the same endpoint once a day. Note that Vercel Hobby cron schedules can run any time within the hour; that is fine for this purpose. The keep-alive only works once the migration has been applied on the Supabase project.

## Security model

- **Authentication:** Supabase Auth email/password, minimum 8 characters, email auto-confirmed for the core flow (`mailer_autoconfirm: true`). Passwords are handled and hashed by Supabase Auth; Tidy never stores or logs them. Sessions are persisted by `supabase-js` and refreshed automatically.
- **Authorization:** Row Level Security is enabled on `public.lists` and `public.items`. Every policy is scoped to `auth.uid()`:
  - lists: select / insert / update / delete only when `user_id = auth.uid()`;
  - items: the same, **plus** an `EXISTS` check that the parent list is owned by `auth.uid()`.
- **Least-privilege grants:** `anon` and `authenticated` have all table privileges revoked first. `authenticated` then receives only:
  - lists: `SELECT`, `INSERT (name)`, `UPDATE (name)`, `DELETE`;
  - items: `SELECT`, `INSERT (list_id, text)`, `UPDATE (text, done)`, `DELETE`.

  Ownership columns (`user_id`, and an item's `list_id`) cannot be set or changed directly, so nobody can reassign ownership or move an item to another list.
- **Data integrity:** `user_id` defaults to `auth.uid()`; `lists(id, user_id)` is unique and `items(list_id, user_id)` references it with `ON DELETE CASCADE`. Even at table level, an item's owner must match its list's owner. Check constraints trim and bound names (1–60 chars) and item text (1–200 chars).
- **App-level defense in depth:** every client query also filters by the signed-in user's id, but the database is the boundary, not the client. The anon/publishable key is safe to ship because it grants nothing without RLS-approved rows.
- **No secrets in the repo:** only the public anon key is used, supplied through environment variables / untracked `.env.local`. Never add a `service_role` key to the front end.
- **Safe errors and redirects:** auth error text is mapped to short, safe messages; post-login redirects accept only same-origin app paths (no open redirects via `state.from`), and auth pages bounce signed-in users home. The private app never mounts for signed-out visitors, so no list queries are made.
- **Logout resilience:** if `signOut()` fails (for example the network is down), the app falls back to a local-scope sign-out and clears the user state.
- **HTTP headers (`vercel.json`):** strict CSP (`default-src 'self'`; scripts, styles and fonts from self; `connect-src` limited to self + `https://*.supabase.co`/`wss://*.supabase.co`; `object-src 'none'`; `frame-ancestors 'none'`; `base-uri 'self'`; `form-action 'self'`), HSTS, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` denying camera/mic/geolocation/payment/USB, and `Cross-Origin-Opener-Policy: same-origin`. No inline styles or scripts are used, so `style-src 'self'` / `script-src 'self'` hold.

### Data model

```text
auth.users (managed by Supabase)
   │ 1
   │
   ▼ *
public.lists
  id          uuid primary key default gen_random_uuid()
  user_id     uuid not null default auth.uid() → auth.users(id) on delete cascade
  name        text not null                 (trimmed, 1–60 chars)
  created_at  timestamptz not null default now()
  unique (id, user_id)

public.items
  id          uuid primary key default gen_random_uuid()
  list_id     uuid not null ─┐
  user_id     uuid not null default auth.uid() → auth.users(id) on delete cascade
  text        text not null                 (trimmed, 1–200 chars)
  done        boolean not null default false
  created_at  timestamptz not null default now()
  foreign key (list_id, user_id) references public.lists(id, user_id) on delete cascade
```

The migration is idempotent only in the sense that it is intended to run once on a fresh project; to re-apply policy changes on an existing project, drop/recreate the affected objects or reset the project.

## How it works (short version)

- `AuthContext` restores the session once at start-up and subscribes to auth changes. `RequireAuth` renders only a loader while resolving, redirects signed-out users to `/login` with their original path, and renders the private app (keyed by user id) only when signed in. `PublicOnly` does the reverse for `/login` and `/signup`.
- `ListsContext` loads the user's lists with embedded items (ordered client-side by creation time), exposes mutations that update local state on success, and rolls back optimistic done toggles if the server rejects them.
- `ListPage` renders open and done items in creation order, exposes rename/delete for lists and edit/delete for items, and uses a native `<dialog>` for delete confirmation.
- Failures never leave a button stuck in a pending state: every request is normalised through a helper that catches both `{ error }` responses and rejected promises, and form focus returns to the field to correct.

## Acceptance checklist (manual QA)

- [ ] Open the site in a fresh browser: redirected to `/login`; no list content visible.
- [ ] Sign up with email + password (≥ 8 chars); empty fields and mismatches show inline errors; duplicate email explains and links to login.
- [ ] Log in with a wrong password: clear error; correct password logs in.
- [ ] Create a list; blank name shows an error; the list appears in the sidebar with `0 open`.
- [ ] Add two items; ticking the first moves it to **Done** with distinct styling, leaves the other in **To do**, and updates counts in the sidebar, list meta and home stats.
- [ ] Edit an item's text, untick a done item (it returns to open order), delete an item.
- [ ] Rename a list; delete a list via the confirmation dialog (Cancel keeps it; confirming removes it and its items).
- [ ] Refresh: still signed in, same lists/items/state.
- [ ] Log in from a different browser/device: same data.
- [ ] Log out; protected URLs redirect to login; browser Back does not reveal list data.
- [ ] Create a second account: its sidebar is empty; opening the first account's `/lists/<id>` URL says the list wasn't found; direct REST calls with the second account cannot see/change the first account's rows.
- [ ] Toggle a phone viewport (~390×844): single-pane navigation works, no horizontal scrolling, touch targets remain comfortable.
- [ ] After deployment: `/api/keepalive` returns `ok: true`, security headers are present, and the app is reachable over HTTPS without a Vercel login.

## Known limitations / intentional scope

- Email/password only: no password-reset email flow, magic links or OAuth providers yet. A forgotten password currently needs a reset from the Supabase dashboard.
- No account self-deletion or data export in the UI; deleting the auth user from the Supabase dashboard cascades and removes all lists and items.
- No sharing/collaboration, drag-and-drop ordering, due dates, filters, dark mode or offline mode. These are optional stretch goals, deliberately left out so the core stays small and reliable.
- The keep-alive depends on the Vercel cron running and the migration (including `public.keepalive()`) being applied to the Supabase project it points at.

# Tidy

Tidy is a deliberately simple, private lists-and-items web app. Sign up with an email and password, make a list, add what matters, and tick things off. Open items stay on top; finished items move below them into a separate **Done** section. You can also set due dates, filter and reorder items, share a list with another Tidy account, and switch between light and dark mode.

Built with **React 19 + Vite + TypeScript** on the front end and **Supabase (Auth + Postgres with Row Level Security)** on the back end, hosted on **Vercel**.

## Live app

- **App:** <https://tidy-omega.vercel.app>
- **Login:** <https://tidy-omega.vercel.app/login>
- **Repository:** <https://github.com/Larrikin47/Tidy>

- Test credentials email : atf@warmup.com
                Password : 4tfteamvector
    

The production site is deployed from `main` by Vercel. See [Deploy to Vercel](#deploy-to-vercel) for the hosting setup and post-deploy checks.

## What it does

### Accounts and auth safety

- **Email + password accounts:** sign up, log in and log out. Passwords must be at least 8 characters; the confirmation field must match.
- **Clear errors:** inline messages for empty or invalid fields, wrong credentials, duplicate sign-ups (with a link to log in), rate limits, weak passwords and connection/server failures. Focus moves to the field or alert that needs attention.
- **Persistent sessions:** a signed-in session survives refresh and works from another browser or device. Logging out clears local state even if the network request fails.
- **Private by default:** signed-out visitors are redirected to `/login`, the private app never mounts for them, and no list data is rendered or queried. Unknown list URLs show a not-found state rather than anyone else's data.
- **Confirmation-compatible auth UX:** if a sign-up response has no session (for example on a project that requires email confirmation), the app switches to a calm **Check your email** panel with **Resend email**, **Use a different email** and a log-in link. Unconfirmed logins are explained with a resend option. `/auth/confirm` handles `token_hash` + `type` links, `?code=` PKCE links and implicit `#access_token=` links, with friendly expired/error states. The hosted Supabase project currently auto-confirms accounts, so sign-up normally enters the app immediately.
- **Password reset:** `/forgot-password` requests a reset link without revealing whether an account exists, then shows a check-email step with resend. `/reset-password` only renders the form with a valid recovery session; it validates the new password and updates it through Supabase Auth. No auth screen mentions the auth provider, its dashboard or project settings.

### Lists and items

- **Lists:** create, rename and delete with a confirmation dialog. The sidebar shows each list's open-item count; shared-with-me lists are tagged.
- **Items:** add, edit text, delete, and tick done/undone. Done items look distinct and always move below open items. Open counts stay in sync in the sidebar, list header, home overview and filter bar.
- **Due dates (optional):** set or clear a due date while adding or editing an item. Labels are computed from local calendar dates: `Overdue · Dec 21`, `Due today`, `Due tomorrow` or `Due Jan 4` (with a year when outside the current year). Completed items keep a quiet date and are never marked overdue.
- **Filters:** **All / To do / Done** with live counts and helpful empty states. **Clear completed** asks for confirmation, reports how many items were removed and switches off an empty **Done** filter.
- **Manual ordering:** drag open items using the handle, or use the always-available **Move up / Move down** buttons (labelled for screen readers). Order is optimistic in the UI, persisted through a checked RPC, and rolled back with an error toast if saving fails. Completed items stay out of the open-item ordering.

### Sharing and collaboration

- **Invite by email:** a list owner can share a list from the **Share** dialog with an existing Tidy account. The dialog lists people with access and shows clear outcomes for unknown emails, inviting yourself, duplicate invites, invalid input, missing accounts and network errors.
- **Collaborator permissions:** a shared list appears in the collaborator's sidebar tagged **Shared with you**. Collaborators can add, edit, tick/untick, delete, reorder and clear completed items. Only the owner can rename or delete the list, invite people or remove access.
- **Removing access:** the owner can remove a collaborator; the list disappears from that person's sidebar on reload and all direct reads/writes are refused by the database.
- **Enforced in Postgres:** sharing is stored in `public.list_shares` and all writes go through security-definer RPCs, with Row Level Security deciding what each authenticated user can read or change. See [Security model](#security-model).

### Appearance and accessibility

- **Dark mode:** follows the system `prefers-color-scheme` on first visit, with a persisted light/dark toggle in the sidebar and auth footer (`localStorage` key `tidy-theme`). The `<meta name="theme-color">` value stays in sync.
- **Responsive:** a two-pane list/detail layout on desktop becomes a single-pane index/detail layout on phones, with a back link from a list to the index.
- **Accessible interactions:** skip link to main content, semantic landmarks and headings, labelled icon buttons, `aria-pressed` filters, live regions for toasts and reorder announcements, native `<dialog>` confirmations with focus management, visible focus styles, reduced-motion support, and non-drag reorder controls.
- **Self-contained assets:** fonts are bundled via `@fontsource-variable` (no third-party font CDN) and the build satisfies a strict self-only Content-Security-Policy.

## Stack

| Layer | Choice |
| --- | --- |
| UI | React 19, React Router 7, TypeScript 5.9 |
| Build | Vite 8 |
| Fonts | `@fontsource-variable/fraunces` + `@fontsource-variable/dm-sans` (self-hosted) |
| Auth + data | Supabase Auth (email/password), Supabase Postgres, PostgREST, Row Level Security and RPCs |
| Hosting | Vercel (static Vite build, one serverless function, daily cron, security headers) |
| Tests | Vitest + Testing Library (unit/component), Playwright (live browser E2E) |
| CI | GitHub Actions (typecheck, unit tests, production build) |
| Local database tooling | Supabase CLI (`supabase/config.jsonc`, migrations) |

## Project layout

```text
api/keepalive.ts                       Vercel cron handler → Supabase keepalive RPC
public/                                favicon and static assets
src/
  components/                          layouts, guards, sidebar, item row, dialogs, theme toggle, icons
  context/                             Auth, Lists (data layer), Theme and Toast providers
  hooks/                               document title helper
  lib/                                 env/client, validation, error mapping, auth flows,
                                       local dates, list ordering/filtering helpers
  pages/                               Login, Signup, ForgotPassword, ResetPassword,
                                       AuthConfirm, Home, List
  App.tsx / main.tsx / styles.css      routes, entry point and all styling (light/dark/responsive)
  types.ts                             shared List, Item, Share and filter types
supabase/
  config.jsonc                         hosted auth URL + auto-confirm configuration
  migrations/0001_init.sql             schema, RLS, grants, keepalive RPC
  migrations/0002_sharing_due_dates_reorder.sql
                                       due dates, ordering, shares, RLS updates and RPCs
tests/unit/                            Vitest + Testing Library tests and in-memory fake Supabase
tests/e2e/                             Playwright specs: UI, features, auth UX, isolation, deployment
.github/workflows/ci.yml               CI: npm ci, typecheck, unit tests, build
vercel.json                            SPA rewrite, security headers, daily cron
playwright.config.ts                   local preview web server / E2E_BASE_URL target and projects
```

## Run locally

### 1. Create and prepare a Supabase project

1. Create a project at [supabase.com](https://supabase.com) (the free tier is enough).
2. Apply the migrations in order, either by pasting them into the Supabase dashboard **SQL Editor** or with the Supabase CLI:

   ```bash
   npx supabase link --project-ref <project-ref>
   npx supabase db push
   ```

   - `0001_init.sql` creates `lists`, `items`, the keepalive RPC, grants and RLS.
   - `0002_sharing_due_dates_reorder.sql` adds due dates, `position`, `list_shares`, updated RLS and the `share_list`, `unshare_list` and `reorder_items` RPCs.

3. Configure Auth for your project:

   - Keep the **Email** provider enabled and disable anonymous sign-ins.
   - For immediate sessions after sign-up, auto-confirm email addresses (`mailer_autoconfirm: true`). The checked-in [`supabase/config.jsonc`](supabase/config.jsonc) sets this up for the hosted Tidy deployment with `enable_confirmations: false`. For your own domain, update `site_url` and `additional_redirect_urls` in that file and push it, or set them in the dashboard:

     ```bash
     npx supabase config push --remote=<project-ref>
     ```

   - In the dashboard (or the config file), set **Site URL** to your app URL and add redirect URLs for `/auth/confirm`, `/reset-password`, the app origin and `http://localhost:5173/**`.
   - Tidy enforces an 8-character minimum password in its forms; set the Auth password minimum length to 8 as well if you want the server to match.
   - **Email delivery:** password-reset and confirmation emails need a working SMTP sender. Supabase's built-in email service only delivers to project team addresses and is heavily rate-limited. Configure custom SMTP in the Supabase dashboard for real users (see [Known issues and limitations](#known-issues-and-limitations)).

   The app also supports projects where confirmation is enabled: sign-up then shows the **Check your email** panel and `/auth/confirm` handles the link.

4. Under **Project Settings → API**, copy the **Project URL** and the **anon / publishable key**. Never use or ship the `service_role` / secret key in the browser.

> The migrations are required. Without them the tables, policies, RPCs and keepalive function do not exist. Each migration ends with `notify pgrst, 'reload schema'` so PostgREST sees new objects immediately.

### 2. Environment variables

Copy `.env.example` to `.env.local` and fill in the two public values:

```bash
VITE_SUPABASE_URL=https://<project-ref>.supabase.co
VITE_SUPABASE_ANON_KEY=<anon-or-publishable-key>
```

Both are client-side configuration. Vite inlines anything starting with `VITE_` into the browser bundle, so **never** put a `service_role` or secret key in a `VITE_` variable. `.env.local` and other `.env.*` files (except `.env.example`) are git-ignored.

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
| `npm run test:e2e` | Playwright E2E against a local production preview or `E2E_BASE_URL` |
| `npm run test:e2e:ui` | Playwright interactive UI mode |

## Tests

### Unit and component tests (`npm test`)

**151 tests across 10 files**, all offline — no network or Supabase project required:

- `validation.test.ts` — email normalisation/validation, password length and confirmation, list-name, item-text and due-date rules.
- `authErrors.test.ts` — friendly mapping of auth errors (including unconfirmed accounts, rate limits, network failures), data-error fallback and safe same-origin redirects.
- `dates.test.ts` — local-calendar ISO helpers and due-date labels (overdue, today, tomorrow, later, done).
- `lists.test.ts` — normalisation, manual ordering, open/done splitting, counts, filters and reorder permutations.
- `keepalive.test.ts` — cron handler methods, env fallbacks, key headers, upstream failures.
- `theme.test.tsx` — system preference, stored preference, toggling/persistence and `theme-color` sync.
- `auth.test.tsx` — signed-out guards, validation, wrong credentials, duplicate sign-up, session restore on refresh, cross-browser login, logout fallback.
- `authFlows.test.tsx` — confirmation-compatible sign-up panel/resend, auth-link landing (`token_hash`, `?code`, implicit hash, errors/expiry), password-reset request/resend, reset form and no-provider-copy checks.
- `lists-ui.test.tsx` — list/item CRUD, counts, done ordering/undo, rename/delete confirmations, load errors, rollback of rejected optimistic updates, user isolation and a first-time visitor flow.
- `features-ui.test.tsx` — due dates/chips, filters and empty states, clear completed confirmation/failure, move buttons/drag-and-drop/rollback, share dialog outcomes/removal and collaborator access/revocation.

UI tests render the real `<App />` against an in-memory fake Supabase client (`tests/unit/fakeSupabase.ts`) that enforces ownership and sharing rules like the real RLS policies. The live database policies and RPCs are verified separately by the Playwright isolation spec.

### End-to-end tests (`npm run test:e2e`)

Playwright runs real Chromium against the app and a real Supabase project. Requirements:

- `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in `.env.local` (or the environment);
- both migrations applied to that project;
- a Chromium binary: `npx playwright install chromium`.

Run against a local production build (the config builds and starts `npm run preview` on `127.0.0.1:4173`):

```bash
npm run test:e2e
```

Run against the deployed site:

```powershell
# PowerShell
$env:E2E_BASE_URL = 'https://tidy-omega.vercel.app'
npm run test:e2e
```

```bash
# bash / zsh
E2E_BASE_URL='https://tidy-omega.vercel.app' npm run test:e2e
```

Specs (`13` tests total):

- **`core.spec.ts`** (3, desktop) — signed-out redirects; first-time sign-up → list → item → tick without instructions; refresh persistence; second signed-out browser sees nothing until login; logout; wrong credentials, invalid input and duplicate sign-up; signed-in users skipping auth pages; full list/item lifecycle, counts, ordering and delete confirmations.
- **`mobile.spec.ts`** (1, Pixel 7) — sign up, create a list, add/tick items, move between list and index with the single-pane layout, no horizontal overflow, refresh persistence.
- **`features.spec.ts`** (2, desktop) — due-date add/edit/clear, filters and counts, Move up/down reordering, clear-completed confirmation and reload persistence; share dialog, collaborator access, owner-only controls, live RLS checks and access revocation.
- **`auth-ux.spec.ts`** (2, desktop) — dark-mode default/toggle/persistence/`theme-color`; forgot-password flow, confirm/reset landing pages, and checks that no auth screen mentions the auth provider or project settings.
- **`isolation.spec.ts`** (3, API level) — anonymous table access denied while `rpc/keepalive` works; a second user cannot read/change/delete/inject the first user's rows or move themselves into a shared list; column grants block moving items between lists or changing ownership; anon cannot call the sharing/reorder RPCs.
- **`deployment.spec.ts`** (2) — runs only when `E2E_BASE_URL` is set: SPA deep-link rewrite, security headers/CSP from `vercel.json`, unknown `/api/*` returns 404, and `/api/keepalive` returns `200 {"ok":true,…}` while other methods return `405`.

Notes:

- Local runs execute 11 tests and skip the 2 deployment checks because Vite preview does not run Vercel serverless functions or headers.
- Test accounts are created through the public sign-up endpoint with unique `tidy-…@example.com` addresses and are not deleted afterwards (that would need a service-role key, which this project does not use). Use a dedicated Supabase project if that matters, and tidy accounts in the dashboard occasionally.
- The Playwright config loads `.env.local` automatically.

### Continuous integration

[`.github/workflows/ci.yml`](.github/workflows/ci.yml) runs on pushes to `main`, pull requests and manual dispatch:

1. `npm ci`
2. `npm run typecheck`
3. `npm test`
4. `npm run build`

The build step gets placeholder `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` values so the bundle compiles without secrets; unit tests never contact Supabase. E2E is intentionally not in CI because it writes real accounts to a live Supabase project.

## Deploy to Vercel

Tidy is already hosted on Vercel at <https://tidy-omega.vercel.app>. To deploy your own copy or ship changes from `main`:

1. Push the repository to GitHub/GitLab/Bitbucket and import it in Vercel. Vite is auto-detected; `vercel.json` supplies:
   - build command `npm run build` and output directory `dist`;
   - an SPA rewrite for every path except `/api/*`;
   - security headers including a strict Content-Security-Policy;
   - a daily cron job `GET /api/keepalive` at `0 12 * * *`.
2. Add environment variables for **Production**, **Preview** and **Development**:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
   - Optionally `SUPABASE_URL` / `SUPABASE_ANON_KEY` for the keepalive function only; the `VITE_` names take precedence.

   `VITE_*` values are baked in at build time, so redeploy after changing them.
3. Apply both Supabase migrations and configure Auth URLs as described in [Run locally](#run-locally):
   - Site URL: `https://<your-deployment>.vercel.app`
   - Redirect URLs: `https://<your-deployment>.vercel.app/auth/confirm`, `/reset-password`, the app wildcard, and `http://localhost:5173/**` if you develop locally.
   - `supabase/config.jsonc` contains the hosted configuration; edit URLs for a different deployment before using `npx supabase config push`.
4. Deploy. Make sure the production deployment is publicly reachable (Vercel Deployment Protection / Vercel Authentication off) so visitors do not need a Vercel account.
5. Verify the deployment:
   - run the full E2E suite with `E2E_BASE_URL=https://<your-deployment>.vercel.app npm run test:e2e`;
   - `curl https://<your-deployment>/api/keepalive` returns `{"ok":true,"checkedAt":"…"}`;
   - `curl -I https://<your-deployment>/login` shows the CSP and security headers;
   - open the site on desktop and a phone, sign up, create a list, tick an item, set a due date, reorder, filter, toggle dark mode, and share a list with a second account.

### Why is there a keep-alive?

Free Supabase projects pause after **7 days without activity**. Vercel's daily cron calls `/api/keepalive`, which makes a real but tiny Postgres query so the project never sits idle for a week.

- `api/keepalive.ts` handles `GET` only (other methods return `405` + `Allow: GET`), sets `Cache-Control: no-store`, and `POST`s `{}` to `${SUPABASE_URL}/rest/v1/rpc/keepalive` with the **public anon key**.
- For legacy JWT anon keys (starting with `eyJ`) it also sends `Authorization: Bearer <anon-key>`; for newer opaque publishable keys only the `apikey` header is sent.
- `public.keepalive()` is a `stable`, `security invoker` SQL function with `search_path = ''`; it returns `true`, exposes no data and is executable only by `anon` (revoked from `PUBLIC`). The `anon` role has no privileges on `lists`, `items` or `list_shares`.
- Responses: `200 {"ok":true,"checkedAt":"…"}` on success, `405` for non-GET, `502` if Supabase rejects/fails, `503` if env vars are missing.

If you use a different scheduler, send a `GET` to the same endpoint once a day. Vercel Hobby cron schedules can run at any time within the scheduled hour, which is fine for this purpose. The keep-alive only works once the migrations have been applied to the Supabase project it points at.

## Security model

- **Authentication:** Supabase Auth email/password (the app enforces at least 8 characters). Passwords are hashed and managed by Supabase Auth; Tidy never stores or logs them. Sessions persist in the browser through `supabase-js` and refresh automatically. Email auto-confirm is enabled for the hosted project (`supabase/config.jsonc`), while the confirmation-compatible flow remains available for projects that verify email addresses first.
- **Authorization boundary:** Row Level Security is enabled on `public.lists`, `public.items` and `public.list_shares`. The browser uses only the public anon/publishable key; every request is checked against `auth.uid()` and the table privileges.
- **Least-privilege column grants:** `anon` has no privileges on the user tables. `authenticated` receives only:
  - `lists`: `SELECT`, `INSERT (name)`, `UPDATE (name)`, `DELETE`;
  - `items`: `SELECT`, `INSERT (list_id, text, due_date)`, `UPDATE (text, done, due_date)`, `DELETE`;
  - `list_shares`: `SELECT` only (all writes go through RPCs).

  Ownership columns (`user_id`, `list_id`), `done` on insert and `position` on items cannot be written directly by clients. A new item is automatically placed at the end of its list by the `set_item_position` trigger; `reorder_items` is the only other way to change order.
- **RLS policies (migration 0002):**
  - `lists`: readable by the owner or a collaborator (`can_access_list`); insert only as yourself; update/delete only the owner (`is_list_owner`).
  - `items`: readable/writable by anyone who can access the list (`can_access_list(list_id)`); inserts must also set `user_id = auth.uid()`. There is no direct column grant for `list_id`, so an item cannot be moved to another list through the REST API.
  - `list_shares`: readable by the invited user (their own share row) or the list owner; written only by the security-definer RPCs below.
- **Security-definer helpers and RPCs:** `is_list_owner(uuid)` and `can_access_list(uuid)` are stable yes/no helpers with `set search_path = ''`; execute is revoked from `public`/`anon`. The write RPCs are also `security definer`, empty-`search_path`, and executable only by `authenticated` (anon calls get 401/403 or 404):
  - `share_list(target_list_id, invitee_email)` — caller must own the list; normalises the email; requires an existing Tidy account, rejects self-invites and duplicates; returns `shared`, `already_shared`, `not_found`, `self`, `not_owner`, `not_authenticated` or `invalid_email`.
  - `unshare_list(target_list_id, member_user_id)` — owner only; returns `true` when a share was removed.
  - `reorder_items(target_list_id, item_ids)` — caller must own or collaborate on the list; `item_ids` must be a complete, duplicate-free permutation of every item in the list, so partial or cross-list updates are rejected.
- **Data model:**

  ```text
  auth.users (managed by Supabase)
     │ 1
     ├──< public.lists            id, user_id (owner), name, created_at
     │        │ 1
     │        ├──< public.items     id, list_id, user_id (creator), text, done,
     │        │                     due_date, position, created_at
     │        └──< public.list_shares  list_id, user_id, email, created_at
     │                                  primary key (list_id, user_id)
     └──< (owner / creator / share references cascade when a user is deleted)
  ```

  Check constraints trim and bound list names (1–60 chars) and item text (1–200 chars). `items.list_id` cascades on list deletion; a trigger assigns `position` (spacing by 1000). Deleting an auth user cascades through the foreign keys to their lists, items and shares.
- **App-level defense in depth:** client mutations scope by the signed-in user/list, loaded lists are filtered to owned or shared entries, and the private app never mounts for signed-out visitors. Post-login redirects accept only same-origin app paths (no open redirects via router state). Auth errors are mapped to short, safe copy instead of raw server messages. If sign-out fails (for example offline), the app falls back to a local-scope sign-out and clears user state.
- **No secrets in the repo:** only the public anon key is used, supplied through environment variables / an ignored `.env.local`. Never add a `service_role` key to the front end or repository.
- **HTTP security headers (`vercel.json`):** strict CSP (`default-src 'self'`; scripts, styles and fonts from self; `connect-src` limited to self + `https://*.supabase.co`/`wss://*.supabase.co`; `object-src 'none'`; `frame-ancestors 'none'`; `base-uri 'self'`; `form-action 'self'`; `upgrade-insecure-requests`), HSTS, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` denying camera/microphone/geolocation/payment/USB, and `Cross-Origin-Opener-Policy: same-origin`. No inline styles or scripts are used.

## Acceptance checklist (manual QA)

- [ ] Open the site in a fresh browser: redirected to `/login`; no list content or list query visible.
- [ ] Sign up with email + password (≥ 8 chars): empty fields, invalid email, short password and mismatched confirmation show inline errors; duplicate email explains and links to login with the email prefilled.
- [ ] Log in with a wrong password: clear error, URL stays `/login`, password field is focused; the correct password logs in.
- [ ] Forgot password: typed email carries into `/forgot-password` and back; invalid input is caught; request shows the check-email panel; `/auth/confirm` and `/reset-password` without valid tokens explain the problem and never mention the provider or project settings.
- [ ] Create a list; blank names show an error; the list appears in the sidebar with `0 open`.
- [ ] Add two items, optionally with due dates; tick one: it moves to **Done** with distinct styling and quiet due label, the other stays in **To do**, and counts update in the sidebar, list meta and home overview.
- [ ] Edit an item's text and due date, clear its due date, untick a done item (it returns to open order), delete an item.
- [ ] Use **All / To do / Done** filters with counts; an empty **Done** filter shows its empty state; **Clear completed** asks for confirmation, reports the count and keeps items if cancelled.
- [ ] Reorder open items with **Move up / Move down** and by drag-and-drop; refresh and confirm the order persisted. Confirm only open items reorder and completed items stay below.
- [ ] Share the list with a second existing account: the sidebar shows the shared count; log in as the second account, confirm **Shared with you**, add/edit/tick/reorder/delete items, and confirm Rename/Delete/Share are unavailable. Remove access as the owner and confirm the list is gone for the second account after refresh.
- [ ] Rename a list; delete a list via the confirmation dialog (Cancel keeps it; confirming removes it and its items).
- [ ] Refresh: still signed in, same lists/items/order/due dates/sharing/theme.
- [ ] Log in from a different browser/device: same server-stored data.
- [ ] Log out; protected URLs redirect to login; browser Back does not reveal list data.
- [ ] Create a second account: its sidebar is empty; opening the first account's `/lists/<id>` URL says the list wasn't found; direct REST calls with the second account cannot see/change the first account's rows.
- [ ] Toggle dark mode; reload and confirm `data-theme`, stored preference and meta theme colour persist; a fresh dark-system browser starts dark.
- [ ] Toggle a phone viewport (~390×844): single-pane navigation works, share dialog and list toolbar are usable, no horizontal scrolling, controls remain comfortably tappable.
- [ ] After deployment: full E2E passes with `E2E_BASE_URL`, `/api/keepalive` returns `ok: true`, security headers are present, and the app is publicly reachable over HTTPS without a Vercel login.

## Known issues and limitations

- **Password-reset email delivery needs custom SMTP.** The reset request UI, link-landing states and password update flow are implemented and unit-tested, but the hosted Supabase project's built-in email service only sends to project team addresses and is rate-limited. Configure custom SMTP in Supabase Auth before relying on reset emails for arbitrary users. The same applies to sign-up confirmation emails if confirmations are enabled; hosted Tidy currently auto-confirms.
- **Sharing is limited to existing accounts.** You can only invite an email that already belongs to a Tidy account; there are no pending invitations or sign-up-on-invite flow. A list owner can learn whether an email has an account from the share result (`not_found` vs success), which is accepted for this small collaborative model.
- **No realtime sync.** Changes are loaded on sign-in, after local mutations, via **Refresh lists**, and on reload. Changes made in another tab or device are not pushed live.
- **Due dates are date-only.** There are no times of day, reminders, notifications or time-zone conversions; `YYYY-MM-DD` values are interpreted as local calendar dates and formatted in the browser's locale (`en-US` short dates).
- **Drag-and-drop needs a pointer.** HTML5 drag handles are intended for desktop/mouse use; use the **Move up / Move down** buttons on touch screens or with a keyboard.
- **No account self-deletion or data export UI.** Deleting the auth user in the Supabase dashboard cascades through and removes that user's lists, items, shares and access.
- **E2E accounts persist.** Playwright sign-ups create real accounts in the target Supabase project and are not deleted automatically.
- **Keep-alive depends on hosting.** The Vercel cron + `/api/keepalive` only prevent free-tier pausing while deployed with the migrations applied; another scheduler can call the same endpoint daily.
- **Production is built from `main`.** After pushing changes that rely on migration `0002` (and the updated frontend), trigger a Vercel redeploy and run the full E2E suite against `https://tidy-omega.vercel.app`.

## Out of scope

- OAuth/social login, magic links, passkeys or multi-factor authentication.
- Projects, folders, tags, nested lists, notes, attachments or rich-text items.
- Viewer/commenter roles, share links, public lists, team workspaces, realtime presence or notifications.
- Recurring due dates, due times, calendar sync or reminder emails/push.
- Offline/PWA support, native apps, internationalisation, account self-service deletion or data export.

## How it works (short version)

- `AuthContext` restores the session once at start-up, subscribes to auth changes and exposes a resilient `signOut`. `RequireAuth` renders only a loader while resolving, redirects signed-out visitors to `/login` with their original path, and mounts the private app keyed by user id only when signed in. `PublicOnly` does the reverse for `/login`, `/signup` and `/forgot-password`. `/auth/confirm` and `/reset-password` render outside those guards so email links work during session creation.
- `AuthConfirmPage` snapshots the initial URL synchronously (`initialUrl.ts`) before `supabase-js` can consume tokens, then verifies `token_hash` links with `verifyOtp`, exchanges `?code` links if needed, or accepts an implicit-hash session once auth resolves.
- `ListsContext` loads the user's lists with embedded items and shares, filters to owned/shared entries, exposes mutation helpers and normalises both `{ error }` responses and rejected promises so controls never stay stuck. Done toggles and reorders apply optimistically and roll back on failure; reorders send the complete item permutation to `reorder_items`.
- `ListPage` handles add/edit/delete/rename/clear/share dialogs, filters, due-date form validation and the open-item reorder controls; `ItemRow` owns per-item edit/toggle/delete state, due chips and the drag handle; `ShareDialog` manages invites and removals through owner-only RPCs.
- `ThemeProvider` applies the system preference on first visit with a `localStorage` override and updates both `data-theme` and the meta theme colour. `ToastProvider` supplies accessible status/alert toasts for failures and confirmations.
- Failures never leave a button stuck in a pending state: pending flags clear in `finally`/after normalised results, focus returns to the field or alert to correct, and `<dialog>` confirmations wait for the request before closing.

# Streamcast

A live / automated / hybrid **webinar platform**. Hosts create webinars, capture
registrants, broadcast (live WebRTC, pre-recorded video, or YouTube), engage
attendees (chat, polls, Q&A, timed offers), send automated email sequences, offer
on-demand replays, and sell access via subscriptions.

- **Full stack & what each technology does:** [`docs/TECH_STACK.md`](docs/TECH_STACK.md)
- **Rollback / recovery runbook:** [`docs/ROLLBACK.md`](docs/ROLLBACK.md)

Built with TanStack Start (React 19) + Vite, Supabase (Postgres/Auth/Realtime/
Storage), LiveKit, Mux, Paystack, Groq, and SMTP email. Deployed on Vercel.

---

## Prerequisites

- **Node.js 20+** (developed on 22/24) and npm
- Accounts / projects for the external services (free tiers work to start):
  - **Supabase** (database, auth, storage)
  - **Mux** (recorded video)
  - **LiveKit** (live video) — LiveKit Cloud is easiest
  - **Groq** (AI chat generation)
  - **Paystack** (billing) — optional until you enable subscriptions
  - An **SMTP** mailbox (e.g. Hostinger) for transactional email

## 1. Clone & install

```bash
git clone https://github.com/codingNinja-1/Streamcast.git
cd Streamcast/livestream-studio-main
npm install
```

## 2. Configure environment

```bash
cp .env.example .env
```

Fill in `.env` with your service credentials. See `.env.example` for the full
annotated list. Notes:

- `SUPABASE_*` are server-side; the `VITE_SUPABASE_*` pair mirrors the URL + anon
  key for the browser (only `VITE_`-prefixed vars reach the client).
- `SUPABASE_SERVICE_ROLE_KEY` bypasses RLS — server-only, never expose it.
- `CRON_SECRET` is any long random string; it guards the automation endpoints.
- `PUBLIC_ORIGIN` is your deployed URL (used when the scheduler calls its own hooks).
- `ANTHROPIC_API_KEY` is unused (Groq is the active AI provider) — leave blank.

## 3. Set up the database

Apply the SQL in `supabase/migrations/` to your Supabase project, in filename
order. Two ways:

- **Supabase SQL Editor** (simplest): open each migration file and run it, oldest
  first.
- **Supabase CLI:** `supabase link --project-ref <ref>` then `supabase db push`.

Migrations are additive and idempotent, so re-running is safe. They create the
schema, RLS policies, and the `SECURITY DEFINER` functions the app relies on.

### Supabase dashboard settings

- **Authentication → URL Configuration:** set **Site URL** to your app URL and add
  your `…/reset-password` and `…/dashboard` paths to **Redirect URLs** (required
  for password reset and email confirmation links to work).
- **Storage:** create a public bucket named `Recordings` (matches
  `SUPABASE_S3_BUCKET`).
- Enable the **Google** auth provider if you want Google sign-in.

## 4. Run locally

```bash
npm run dev
```

App runs at **http://localhost:8080**. (Add `http://localhost:8080/**` to Supabase
Redirect URLs for local auth flows.)

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Vite dev server (HMR) on :8080 |
| `npm run build` | Production build (default target) |
| `npm run build:node` | Production build for the **Node/Vercel** target |
| `npm run start` | Run the built Node server (`server-node.mjs`) |
| `npm run lint` | ESLint |
| `npm run format` | Prettier |

## 5. Deploy (Vercel)

The app targets Vercel's Node runtime via `vercel.json` (build command
`build:node`, security headers, and routing are already configured).

1. Push to GitHub and import the repo in Vercel (root = `livestream-studio-main`).
2. Add **all** `.env` variables in Vercel → Settings → Environment Variables
   (Production). Use a `sk_live_` Paystack key + live plan code for real payments.
3. Deploy. Or from the CLI: `npx vercel deploy --prod`.

> The leftover `wrangler.jsonc` / Cloudflare config is dormant — SMTP needs raw
> TCP sockets that edge runtimes don't support, so the app runs on Node/Vercel.

## 6. Scheduled automation (required in production)

Webinar auto-start/-end, the email queue, and recording cleanup are driven by a
once-a-minute ping to `POST /api/public/hooks/tick`. Point an external scheduler
(e.g. **cron-job.org**) at:

```
https://<your-deployment>/api/public/hooks/tick?secret=<CRON_SECRET>
```

Set it to run **every minute**. Without this, reminders won't send and automated
webinars won't start.

## 7. Payments (optional)

To enable Pro subscriptions: create a **Plan** in the Paystack dashboard (recurring,
your price/currency), put its `PLN_…` code in `PAYSTACK_PLAN_CODE`, and add a
webhook pointing to `https://<your-deployment>/api/public/hooks/paystack`. Test
mode and live mode have separate keys/plan codes — verify with test cards before
going live.

## Project layout

```
src/routes/                 file-based routes (pages + /api/public/hooks/*)
src/lib/*.functions.ts       server functions (Mux, LiveKit, Paystack, AI, email, recordings)
src/components/              UI incl. video stages + chat panel
src/integrations/supabase/   DB clients, generated types
supabase/migrations/         Postgres schema, RLS, SECURITY DEFINER functions
docs/                        TECH_STACK.md, ROLLBACK.md
vercel.json                  build config + security headers
server-node.mjs              Node HTTP entry for Vercel
```

## Security notes

- Never commit `.env` (it's gitignored). If a key leaks, rotate it at the provider
  **and** update Vercel + local `.env`.
- RLS policies in `supabase/migrations/` are the real authorization boundary —
  keep them in sync when adding tables.
- The Content-Security-Policy in `vercel.json` allowlists specific external
  origins (Mux, LiveKit, YouTube, Supabase, Paystack). Adding a new third-party
  resource means adding its origin to the matching CSP directive.

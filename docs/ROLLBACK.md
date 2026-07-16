# Rollback & recovery runbook

How to safely undo a bad deploy or configuration change for Streamcast
(TanStack Start app on Vercel + Supabase Postgres + external cron).

## 1. Roll back the application (code)

Vercel keeps every prior deployment as an immutable build. Rolling back is
instant and requires **no rebuild**.

- **Dashboard:** Vercel → project → **Deployments** → pick the last known-good
  deployment → **⋯ → Promote to Production**. The production alias
  (`livestream-studio-main.vercel.app`) repoints immediately.
- **CLI:** `vercel rollback <deployment-url>` (or `vercel promote <url>`).

Then reconcile git so the repo matches what's live:
`git revert <bad-commit>` (preferred — keeps history) and push.

## 2. Environment variables

All secrets live at the **Vercel project** level (Settings → Environment
Variables), not baked into a specific deployment, so a rollback never strands
config. Required vars:

`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_PUBLISHABLE_KEY`,
`VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `CRON_SECRET`,
`PUBLIC_ORIGIN`, `PAYSTACK_SECRET_KEY`, `PAYSTACK_PLAN_CODE`,
`MUX_TOKEN_ID`, `MUX_TOKEN_SECRET`, `GROQ_API_KEY`,
`LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`,
`SMTP_*`, `SUPABASE_S3_*`.

Changing an env var requires a redeploy to take effect. Rotating a leaked key:
update it in Vercel **and** the provider (Supabase / Paystack / Mux / LiveKit),
then redeploy.

## 3. Database migrations

Migrations in `supabase/migrations/` are applied manually via the Supabase SQL
Editor and are written to be **additive and idempotent** (`create ... if not
exists`, `add column if not exists`, `create or replace function`). This is
deliberate: an older app build runs correctly against a newer schema, so a code
rollback never requires a schema rollback.

**Guardrail — keep it that way:** never `DROP COLUMN` / `DROP TABLE` / rename in
a single step. To remove something, do it in two deploys: (1) stop writing to
it, ship, verify; (2) drop it later. The one historical destructive migration
(`20260630140000_drop_old_register_overload.sql`) is already past and safe.

**If a migration itself is bad:** because functions use `create or replace`,
re-running the previous version of the migration file restores the old
behavior. For a bad table/column change, write a new additive migration that
corrects it rather than editing history.

## 4. Scheduled automation (cron)

`cron-job.org` pings `POST /api/public/hooks/tick?secret=<CRON_SECRET>` every
minute. If automation misbehaves after a deploy, you can pause that job in the
cron-job.org dashboard without touching the app — webinar auto-start/-end and
email sending simply stall until re-enabled (nothing is lost; due jobs fire on
the next successful tick).

## 5. Auth / password-reset link expiry

Password-reset and email-OTP link lifetimes are **Supabase project settings**,
not code: Supabase Dashboard → Authentication → **Emails / Providers** →
"Email OTP Expiration" (default 3600s). Shorten there if a tighter window is
required; it applies immediately, no deploy.

## Quick checklist for a bad production deploy

1. Promote the previous Vercel deployment to Production (instant).
2. Confirm the site loads and `/login` works.
3. `git revert` the bad commit and push.
4. If a migration was involved, ship a corrective additive migration — do **not**
   drop/rename.
5. If automation is implicated, pause the cron-job.org job while investigating.

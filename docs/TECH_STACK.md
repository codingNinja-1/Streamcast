# Streamcast — Tech Stack

A live / automated / hybrid webinar platform. Hosts create webinars, capture
registrants, broadcast (live WebRTC, pre-recorded video, or YouTube), engage
attendees (chat, polls, Q&A, timed offers), send automated email sequences, and
sell access via subscriptions. This document maps every major technology to what
it actually does in the codebase.

## At a glance

| Layer | Technology |
|---|---|
| Framework | TanStack Start (React 19, SSR + server functions) |
| Build / dev | Vite 7 |
| Language | TypeScript |
| Hosting | Vercel (Node serverless) |
| Database / auth / realtime | Supabase (Postgres + Auth + Realtime + Storage) |
| Live video | LiveKit (WebRTC) |
| Recorded / VOD video | Mux |
| Alt video source | YouTube embeds |
| Email delivery | Nodemailer over SMTP (Hostinger) |
| Payments | Paystack (NGN subscriptions) |
| AI (simulated chat) | Groq (Llama 3.3) |
| Scheduled jobs | cron-job.org → `/api/public/hooks/tick` |
| UI | Tailwind CSS v4 + Radix UI + lucide-react |

## Framework & runtime

- **TanStack Start** (`@tanstack/react-start`, `@tanstack/react-router`) — the
  full-stack React framework. File-based routing under `src/routes/`, SSR, and
  **server functions** (`createServerFn`) that run trusted server-only code
  (Mux/LiveKit/Paystack/Groq calls, auth checks). The generated route tree is
  `src/routeTree.gen.ts`.
- **React 19** (`react`, `react-dom`) — UI library.
- **TanStack Query** (`@tanstack/react-query`) — client-side data fetching,
  caching, and polling (dashboards, live viewer counts, plan/subscription state).
- **Vite 7** (`vite`, `@vitejs/plugin-react`, `vite-tsconfig-paths`) — dev server
  and production bundler. `@tailwindcss/vite` and `@tanstack/router-plugin` are
  Vite plugins. Build modes: default and `--mode node` (`build:node`) for the
  Vercel/Node target.
- **TypeScript** — everything is typed; `src/integrations/supabase/types.ts` holds
  the generated DB types.

## Hosting & deployment

- **Vercel** — production host. `vercel.json` sets the build (`npm run
  build:node`), routes all requests to the Node server entry, and defines the
  **security headers** (HSTS, CSP, `X-Frame-Options`, etc.).
- **`server-node.mjs`** + **`@whatwg-node/server`** — adapts the framework's
  Web-standard `fetch` handler onto a Node HTTP server for Vercel/any Node host.
- **Note:** `wrangler.jsonc` and `@cloudflare/vite-plugin` remain from an initial
  Cloudflare Workers target that was abandoned (SMTP can't open raw TCP sockets on
  Workers). Production runs on Vercel; the Cloudflare config is dormant.

## Backend: Supabase

Supabase (`@supabase/supabase-js`) is the primary backend — one platform covering
several concerns:

- **Postgres** — all application data (webinars, occurrences, registrations,
  chat, polls, questions, offers, recordings, subscriptions, billing_transactions,
  email templates/jobs, rate-limit events). Schema lives in
  `supabase/migrations/`.
- **Row Level Security (RLS)** — the real authorization boundary. Most client
  reads/writes go straight to Postgres; RLS policies enforce ownership
  (`auth.uid()`, host scoping). `SECURITY DEFINER` Postgres functions handle
  privileged cross-user logic (registration, token validation, plan lookup,
  chat posting, rate limiting).
- **Auth** — email/password + Google OAuth for hosts; a forgot-password flow.
  Attendees are anonymous, authorized by a per-registration `join_token`.
- **Realtime** — live chat, polls, and questions stream to viewers via Postgres
  change subscriptions.
- **Storage** — holds browser-recorded session files before they're handed to Mux.
- Two clients: `client.ts` (anon key, RLS-enforced, browser) and
  `client.server.ts` (service-role key, bypasses RLS, server-only).

## Video

- **LiveKit** (`livekit-client`, `@livekit/components-react`,
  `livekit-server-sdk`) — real-time **live** webinars over WebRTC. The server SDK
  mints scoped access tokens (host = publisher, attendee = subscriber-only);
  egress records live sessions.
- **Mux** (`@mux/mux-node`, `@mux/mux-player-react`) — **VOD / recorded** video:
  ingest, transcoding, HLS playback, and auto-generated caption tracks (used as
  the transcript source for AI chat). Powers pre-recorded "automated" webinars and
  the replay page. `@mux/mux-player-react` is the on-demand player.
- **YouTube** — an alternate video source; embedded via iframe when a host pastes
  a YouTube URL instead of uploading to Mux.

## Email

- **Nodemailer** (`nodemailer`) over **SMTP** (Hostinger) — sends all
  transactional email: registration confirmation, 24h/1h reminders, "live now",
  and the post-webinar follow-up (which links to the replay). Templates are
  per-host and editable; a queue (`email_jobs`) is drained by the cron tick.
- Sending requires a real Node runtime (raw SMTP sockets) — a key reason the app
  runs on Vercel/Node rather than an edge runtime.

## Payments

- **Paystack** (HTTP API, no SDK) — recurring **subscription billing** in Naira
  (Free vs Pro). Server functions initialize hosted checkout and fetch the manage
  link; a signature-verified webhook (`/api/public/hooks/paystack`) syncs
  subscription state and records revenue into `billing_transactions`. Gating
  (AI chat, recording retention) keys off `get_user_plan`.

## AI

- **Groq** (HTTP API, Llama 3.3 70B) — generates realistic, timestamp-anchored
  **simulated chat messages** for automated/replay webinars so evergreen sessions
  feel live (`src/lib/ai-chat.functions.ts`). Pro-gated.
- **`@anthropic-ai/sdk`** is listed as a dependency but is **not currently wired
  into any feature** — Groq is the active AI provider.
- **`pdf-parse`, `mammoth`** — extract text from uploaded PDF/DOCX scripts to feed
  the AI chat generator.

## Scheduled automation

- **cron-job.org** (external) pings `POST /api/public/hooks/tick` every minute
  (shared-secret protected). Each tick: generates upcoming occurrences,
  auto-starts/-ends automated webinars, drains the email queue, and expires
  free-tier recordings. No dedicated job infrastructure.

## UI & styling

- **Tailwind CSS v4** (`tailwindcss`, `@tailwindcss/vite`, `tailwind-merge`,
  `tw-animate-css`, `clsx`, `class-variance-authority`) — utility-first styling.
- **Radix UI** (`@radix-ui/react-*`) — accessible headless primitives (dialogs,
  dropdowns, tabs, tooltips, select, switch, etc.); the app's `components/ui/*`
  wrap these (shadcn-style).
- **lucide-react** — icon set.
- **Supporting UI libs:** `sonner` (toasts), `recharts` (charts), `cmdk` (command
  menu), `vaul` (drawers), `embla-carousel-react` (carousels),
  `react-resizable-panels` (split panes), `react-day-picker` + `date-fns` (dates),
  `input-otp`, `react-hook-form` + `@hookform/resolvers`.

## Validation & tooling

- **Zod** — input validation on every server function and public RPC boundary.
- **ESLint** + **Prettier** (`eslint`, `typescript-eslint`, `eslint-plugin-*`,
  `prettier`) — linting and formatting.
- **`fix-webm-duration`** — patches WebM metadata on browser-recorded sessions
  before upload to Mux.

## Where things live

```
src/routes/            file-based routes (pages + /api hooks)
src/lib/*.functions.ts  server functions (Mux, LiveKit, Paystack, AI, email, recordings)
src/lib/                shared helpers (email templates, SMTP, slug, youtube, errors)
src/components/         UI: stages (mux/youtube/live/replay), chat panel, app shell
src/integrations/supabase/  DB clients, generated types, auth middleware
supabase/migrations/    Postgres schema, RLS policies, SECURITY DEFINER functions
docs/                   ROLLBACK.md, TECH_STACK.md
```

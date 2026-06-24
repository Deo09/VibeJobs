# VibeJobz — Full Setup Guide

South Africa Job Portal | Live jobs from Adzuna + JSearch → Supabase → Frontend

---

## How jobs actually get onto the site (data flow)

```
cron-job.org (hourly trigger)
        ↓ POST with Bearer CRON_SECRET
/api/jobs/sync
        ↓
  ┌─────────────┐       ┌──────────────┐
  │ lib/adzuna.js│       │ lib/jsearch.js│
  │ (9 provinces)│       │ (9 SA queries)│
  └──────┬──────┘       └──────┬───────┘
         └──────────┬──────────┘
                     ↓
         Merge + deduplicate by external_id
                     ↓
       lib/supabaseAdmin.js → upsertJobs()
                     ↓
          Supabase "jobs" table (Postgres)
                     ↓
            /api/jobs/list  (GET, public, cached 5 min)
                     ↓
     public/index.html → fetchJobs() in browser
                     ↓
        Jobs page renders live cards with real
        company URLs — "Apply on [Company] site"
```

The frontend never talks to Adzuna or JSearch directly — it only ever calls `/api/jobs/list`, which reads from Supabase. This keeps your API keys server-side and lets the cron job run independently of whether anyone is browsing the site.

---

## What's in this package

```
jobvibes-complete/
├── public/
│   ├── index.html          ← Full app — Home, Jobs, Courses, Resources, Account
│   ├── manifest.json       ← PWA manifest
│   ├── service-worker.js   ← Offline support + push notifications
│   └── offline.html
│
├── api/
│   ├── jobs/
│   │   ├── sync.js          ← POST — hourly cron pulls Adzuna + JSearch → Supabase
│   │   └── list.js          ← GET  — frontend reads live jobs from Supabase
│   ├── auth/
│   │   ├── signup.js        ← POST — creates Supabase auth user + profile
│   │   └── login.js         ← POST — returns session tokens
│   ├── saved/
│   │   ├── toggle.js        ← POST — save/unsave a job (requires login)
│   │   └── list.js          ← GET  — a user's saved jobs
│   ├── subscription/
│   │   └── status.js        ← GET  — is this user Pro or Free?
│   └── yoco/
│       ├── create-checkout.js  ← POST — starts a Yoco payment session
│       └── webhook.js           ← POST — Yoco calls this on payment success
│
├── lib/
│   ├── adzuna.js            ← Adzuna API client (9 provinces)
│   ├── jsearch.js           ← JSearch/RapidAPI client (9 SA queries)
│   ├── supabaseClient.js    ← Browser-safe Supabase client (anon key)
│   ├── supabaseAdmin.js     ← Server-only Supabase client (service key) + all DB helpers
│   └── pushNotifications.js
│
├── migrations/
│   └── 001_initial_schema.sql   ← Run this in Supabase SQL Editor first
│
├── scripts/
│   └── test-sync.js         ← Manually test Adzuna+JSearch+Supabase before going live
│
├── package.json
└── .env.example              ← Copy to .env.local and fill in
```

---

## Step 1 — Run the Supabase migration

1. Go to your Supabase project → SQL Editor → New query
2. Paste the entire contents of `migrations/001_initial_schema.sql`
3. Click **Run**

This creates `profiles`, `jobs`, `subscriptions`, `saved_jobs`, `push_subscriptions`, all RLS policies, and the auto-profile-on-signup trigger.

---

## Step 2 — Install dependencies

```bash
npm install
```

---

## Step 3 — Set environment variables

Copy `.env.example` → `.env.local`, fill in every blank value, then add the same variables in your hosting provider's dashboard (Vercel/Netlify → Settings → Environment Variables).

| Variable | Where to get it |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase → Project Settings → API |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase → Project Settings → API → `anon` `public` key |
| `SUPABASE_SERVICE_KEY` | Supabase → Project Settings → API → `service_role` key (keep secret!) |
| `ADZUNA_APP_ID` / `ADZUNA_APP_KEY` | https://developer.adzuna.com — free signup |
| `RAPIDAPI_KEY` | https://rapidapi.com/letscrape-6bRBa3QguO5/api/jsearch — subscribe to free tier |
| `CRON_SECRET` | Make up any random string — protects the sync endpoint |
| `YOCO_SECRET_KEY` / `NEXT_PUBLIC_YOCO_PUBLIC_KEY` | Yoco Dashboard → Developers → API Keys |
| `YOCO_WEBHOOK_SECRET` | Yoco Dashboard → Developers → Webhooks (after Step 5) |

---

## Step 4 — Test the sync pipeline locally before relying on cron

```bash
npm run test-sync
```

This calls Adzuna, JSearch, and Supabase one at a time and tells you exactly which one is misconfigured if something fails — much easier to debug than waiting for the hourly cron and checking logs blind.

---

## Step 5 — Deploy and connect the hourly cron

Deploy to Vercel (recommended for Next.js API routes):

```bash
vercel deploy --prod
```

Then set up the free cron at https://cron-job.org:

| Setting | Value |
|---|---|
| URL | `https://vibejonz.co.za/api/jobs/sync` |
| Method | `POST` |
| Header | `Authorization: Bearer <your CRON_SECRET>` |
| Schedule | Every 1 hour |

You can also trigger it manually once after deploy to populate the database immediately, instead of waiting an hour:

```bash
curl -X POST https://vibejonz.co.za/api/jobs/sync \
  -H "Authorization: Bearer YOUR_CRON_SECRET"
```

---

## Step 6 — Configure the Yoco webhook

1. Yoco Dashboard → Developers → Webhooks → **Add Webhook**
2. URL: `https://vibejonz.co.za/api/yoco/webhook`
3. Events: `payment.succeeded`, `payment.failed`, `refund.succeeded`
4. Copy the generated **Webhook Secret** → set as `YOCO_WEBHOOK_SECRET`

---

## How the frontend uses live data

`public/index.html` calls `fetchJobs()` on page load and on every filter change (search, province, type, category — all debounced 300ms). It hits `GET /api/jobs/list?province=...&type=...&search=...&page=...`.

If that endpoint isn't reachable yet (for example, you're just previewing `index.html` as a static file with no backend deployed), the page automatically falls back to a small `DEMO_JOBS` array so the UI never breaks — you'll see a console warning `[Jobs] Live API unavailable, using demo data` in that case. Once your API routes are deployed, real data takes over automatically with no frontend changes needed.

Each job object — whether from Adzuna, JSearch, or the demo fallback — carries its own real `url` field. The "Apply" button in the job detail modal always links straight to that URL in a new tab; it never fakes a successful application.

---

## Auth flow

- Sign up → `POST /api/auth/signup` → creates a Supabase Auth user + `profiles` row (POPI consent recorded)
- Sign in → `POST /api/auth/login` → returns `access_token` / `refresh_token`, stored in `localStorage`
- Saved jobs and subscription status both read the `Authorization: Bearer <access_token>` header
- If the auth API isn't deployed yet, sign in/up falls back to a local demo session so you can still click through the UI

---

## Live Service URLs (your existing deployment)

| Service | URL | Status |
|---|---|---|
| Job Sync | runtime.codewords.ai/jobvibes_job_sync_024f7bf8 | LIVE |
| Yoco Webhook | runtime.codewords.ai/jobvibes_yoco_webhook_cf5fdbfe | LIVE |
| Supabase DB | rcnfuxykvnvrzxmfdrdz.supabase.co | READY |

---

*VibeJobz — Proudly South African*

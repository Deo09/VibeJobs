-- ============================================================
-- JobVibes ZA — Supabase Database Migration
-- File: migrations/001_initial_schema.sql
--
-- HOW TO RUN:
--   1. Go to: https://supabase.com/dashboard/project/rcnfuxykvnvrzxmfdrdz/sql/new
--   2. Paste this entire file
--   3. Click "Run"
-- ============================================================

-- Enable UUID extension
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ── PROFILES ─────────────────────────────────────────────────
-- Automatically created when user signs up via Supabase Auth trigger
CREATE TABLE IF NOT EXISTS public.profiles (
  id                       UUID REFERENCES auth.users(id) ON DELETE CASCADE PRIMARY KEY,
  email                    TEXT,
  full_name                TEXT,
  phone                    TEXT,
  avatar_url               TEXT,
  subscription_status      TEXT DEFAULT 'free'     CHECK (subscription_status IN ('free','premium','cancelled','expired')),
  subscription_expires_at  TIMESTAMPTZ,
  push_subscription        JSONB,                  -- Web Push subscription object
  popi_consented           BOOLEAN DEFAULT FALSE,
  popi_consented_at        TIMESTAMPTZ,
  created_at               TIMESTAMPTZ DEFAULT NOW(),
  updated_at               TIMESTAMPTZ DEFAULT NOW()
);

-- ── JOBS ─────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.jobs (
  id           UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  external_id  TEXT UNIQUE,                        -- e.g. "adzuna_12345" or "jsearch_abc"
  source       TEXT NOT NULL,                      -- 'adzuna' | 'jsearch'
  title        TEXT NOT NULL,
  company      TEXT,
  location     TEXT,
  province     TEXT,
  description  TEXT,
  salary_min   NUMERIC,
  salary_max   NUMERIC,
  job_type     TEXT,                               -- 'Full-time' | 'Part-time' | 'Contract' | 'Learnership'
  url          TEXT,
  logo_url     TEXT,
  category     TEXT,
  remote       BOOLEAN DEFAULT FALSE,
  posted_at    TIMESTAMPTZ,
  is_active    BOOLEAN DEFAULT TRUE,
  created_at   TIMESTAMPTZ DEFAULT NOW()
);

-- ── SUBSCRIPTIONS ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.subscriptions (
  id                  UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id             UUID REFERENCES auth.users(id) ON DELETE CASCADE UNIQUE,
  status              TEXT NOT NULL DEFAULT 'free'  CHECK (status IN ('active','free','expired','cancelled')),
  amount              INTEGER DEFAULT 3000,          -- cents (R30 = 3000 cents)
  yoco_charge_id      TEXT,
  yoco_checkout_id    TEXT,
  current_period_end  TIMESTAMPTZ,
  cancelled_at        TIMESTAMPTZ,
  created_at          TIMESTAMPTZ DEFAULT NOW(),
  updated_at          TIMESTAMPTZ DEFAULT NOW()
);

-- ── SAVED JOBS ────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.saved_jobs (
  id         UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id    UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  job_id     UUID REFERENCES public.jobs(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(user_id, job_id)
);

-- ── PUSH SUBSCRIPTIONS ────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id           UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id      UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  endpoint     TEXT NOT NULL,
  p256dh       TEXT NOT NULL,
  auth         TEXT NOT NULL,
  province     TEXT,                               -- Alert for specific province
  created_at   TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(user_id, endpoint)
);

-- ════════════════════════════════════════════════════════════
-- ROW LEVEL SECURITY (RLS)
-- ════════════════════════════════════════════════════════════

ALTER TABLE public.profiles          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.jobs              ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscriptions     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.saved_jobs        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;

-- Jobs: public read (active only), service role writes
DROP POLICY IF EXISTS "jobs_public_read" ON public.jobs;
CREATE POLICY "jobs_public_read"
  ON public.jobs FOR SELECT
  USING (is_active = TRUE);

-- Profiles: users can read/update their own
DROP POLICY IF EXISTS "profiles_own_select" ON public.profiles;
CREATE POLICY "profiles_own_select"
  ON public.profiles FOR SELECT
  USING (auth.uid() = id);

DROP POLICY IF EXISTS "profiles_own_update" ON public.profiles;
CREATE POLICY "profiles_own_update"
  ON public.profiles FOR UPDATE
  USING (auth.uid() = id);

-- Subscriptions: users can read their own
DROP POLICY IF EXISTS "subs_own_select" ON public.subscriptions;
CREATE POLICY "subs_own_select"
  ON public.subscriptions FOR SELECT
  USING (auth.uid() = user_id);

-- Saved jobs: users can read/insert/delete their own
DROP POLICY IF EXISTS "saved_own_select" ON public.saved_jobs;
CREATE POLICY "saved_own_select"
  ON public.saved_jobs FOR SELECT
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "saved_own_insert" ON public.saved_jobs;
CREATE POLICY "saved_own_insert"
  ON public.saved_jobs FOR INSERT
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "saved_own_delete" ON public.saved_jobs;
CREATE POLICY "saved_own_delete"
  ON public.saved_jobs FOR DELETE
  USING (auth.uid() = user_id);

-- Push subscriptions: users manage their own
DROP POLICY IF EXISTS "push_own" ON public.push_subscriptions;
CREATE POLICY "push_own"
  ON public.push_subscriptions FOR ALL
  USING (auth.uid() = user_id);

-- ════════════════════════════════════════════════════════════
-- TRIGGER: Auto-create profile on signup
-- ════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO public.profiles (id, email, full_name)
  VALUES (
    NEW.id,
    NEW.email,
    NEW.raw_user_meta_data->>'full_name'
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ════════════════════════════════════════════════════════════
-- INDEXES (performance)
-- ════════════════════════════════════════════════════════════
CREATE INDEX IF NOT EXISTS idx_jobs_province    ON public.jobs(province);
CREATE INDEX IF NOT EXISTS idx_jobs_is_active   ON public.jobs(is_active);
CREATE INDEX IF NOT EXISTS idx_jobs_posted_at   ON public.jobs(posted_at DESC);
CREATE INDEX IF NOT EXISTS idx_jobs_source      ON public.jobs(source);
CREATE INDEX IF NOT EXISTS idx_saved_user       ON public.saved_jobs(user_id);
CREATE INDEX IF NOT EXISTS idx_subs_user        ON public.subscriptions(user_id);
CREATE INDEX IF NOT EXISTS idx_push_user        ON public.push_subscriptions(user_id);

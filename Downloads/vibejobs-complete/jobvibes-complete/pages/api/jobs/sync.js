/**
 * VibeJobz — Hourly Job Sync Endpoint
 * POST /api/jobs/sync
 *
 * Called every hour by cron-job.org:
 *   URL:     https://vibejonz.co.za/api/jobs/sync
 *   Method:  POST
 *   Header:  Authorization: Bearer <CRON_SECRET>
 *
 * What it does:
 *   1. Fetches fresh jobs from Adzuna (all 9 provinces)
 *   2. Fetches fresh jobs from JSearch (SA queries)
 *   3. Merges + deduplicates by external_id
 *   4. Upserts into Supabase jobs table
 *   5. Expires jobs older than 3 days
 *   6. Returns sync summary
 */

import { fetchAllAdzunaJobs }  from '../../../lib/adzuna.js'
import { fetchAllJSearchJobs } from '../../../lib/jsearch.js'
import { upsertJobs, expireOldJobs } from '../../../lib/supabaseAdmin.js'

const CRON_SECRET = process.env.CRON_SECRET

export default async function handler(req, res) {
  // ── Auth ──────────────────────────────────────────────────
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' })
  }
  const auth = (req.headers.authorization || '').replace('Bearer ', '').trim()
  if (auth !== CRON_SECRET) {
    return res.status(401).json({ error: 'Unauthorized' })
  }

  const startTime = Date.now()
  const summary   = {
    adzuna:   { fetched: 0, errors: [] },
    jsearch:  { fetched: 0, errors: [] },
    upserted: 0,
    expired:  0,
    errors:   [],
    duration: 0,
  }

  console.log('[Job Sync] Starting sync at', new Date().toISOString())

  // ── 1. Fetch from Adzuna ──────────────────────────────────
  try {
    const { jobs, errors } = await fetchAllAdzunaJobs()
    summary.adzuna.fetched = jobs.length
    summary.adzuna.errors  = errors

    // ── 2. Fetch from JSearch ─────────────────────────────
    const jsResult = await fetchAllJSearchJobs()
    summary.jsearch.fetched = jsResult.jobs.length
    summary.jsearch.errors  = jsResult.errors

    // ── 3. Merge + deduplicate ────────────────────────────
    const allJobs  = [...jobs, ...jsResult.jobs]
    const seen     = new Map()
    const dedupedJobs = []
    for (const job of allJobs) {
      if (!seen.has(job.external_id)) {
        seen.set(job.external_id, true)
        dedupedJobs.push(job)
      }
    }
    console.log(`[Job Sync] Fetched ${allJobs.length} total, ${dedupedJobs.length} unique`)

    // ── 4. Upsert into Supabase ───────────────────────────
    const { inserted, errors: upsertErrors } = await upsertJobs(dedupedJobs)
    summary.upserted = inserted
    if (upsertErrors.length) summary.errors.push(...upsertErrors)

    // ── 5. Expire stale jobs ──────────────────────────────
    await expireOldJobs(3)

  } catch (err) {
    console.error('[Job Sync] Fatal error:', err)
    summary.errors.push(err.message)
    return res.status(500).json({ success: false, summary, error: err.message })
  }

  summary.duration = Date.now() - startTime
  console.log('[Job Sync] Complete:', summary)

  return res.status(200).json({
    success:   true,
    timestamp: new Date().toISOString(),
    summary,
  })
}

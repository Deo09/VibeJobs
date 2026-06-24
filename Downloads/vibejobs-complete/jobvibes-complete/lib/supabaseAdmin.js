/**
 * VibeJobz — Supabase SERVER/ADMIN Client
 * lib/supabaseAdmin.js
 *
 * Uses SERVICE_ROLE key — bypasses RLS.
 * ONLY import in API routes / server functions. NEVER in browser code.
 */

import { createClient } from '@supabase/supabase-js'

const SUPABASE_URL     = process.env.NEXT_PUBLIC_SUPABASE_URL
const SUPABASE_SERVICE = process.env.SUPABASE_SERVICE_KEY

if (!SUPABASE_URL || !SUPABASE_SERVICE) {
  throw new Error('[Supabase Admin] Missing SUPABASE_SERVICE_KEY env var')
}

export const supabaseAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE, {
  auth: { persistSession: false, autoRefreshToken: false },
})

// ─────────────────────────────────────────────────────────────
// HELPER FUNCTIONS
// ─────────────────────────────────────────────────────────────

/**
 * Upsert a batch of jobs (deduplicated by external_id)
 * @param {Array} jobs - Array of job objects
 * @returns {{ inserted: number, errors: Array }}
 */
export async function upsertJobs(jobs) {
  if (!jobs?.length) return { inserted: 0, errors: [] }

  // Batch in chunks of 100 to avoid Supabase row limits
  const CHUNK = 100
  let inserted = 0
  const errors = []

  for (let i = 0; i < jobs.length; i += CHUNK) {
    const chunk = jobs.slice(i, i + CHUNK)
    const { error, count } = await supabaseAdmin
      .from('jobs')
      .upsert(chunk, {
        onConflict:       'external_id',
        ignoreDuplicates: false,
        count:            'exact',
      })
    if (error) {
      errors.push(`Chunk ${i}–${i + CHUNK}: ${error.message}`)
    } else {
      inserted += count || chunk.length
    }
  }
  return { inserted, errors }
}

/**
 * Soft-delete jobs older than N days that haven't been refreshed
 * @param {number} days - default 3
 */
export async function expireOldJobs(days = 3) {
  const cutoff = new Date()
  cutoff.setDate(cutoff.getDate() - days)

  const { error } = await supabaseAdmin
    .from('jobs')
    .update({ is_active: false })
    .lt('created_at', cutoff.toISOString())
    .eq('is_active', true)

  if (error) console.error('[expireOldJobs]', error.message)
}

/**
 * Get active jobs with optional filters
 */
export async function getJobs({ province, type, category, search, page = 1, limit = 20 } = {}) {
  let query = supabaseAdmin
    .from('jobs')
    .select('*', { count: 'exact' })
    .eq('is_active', true)
    .order('posted_at', { ascending: false })
    .range((page - 1) * limit, page * limit - 1)

  if (province) query = query.eq('province', province)
  if (type)     query = query.eq('job_type', type)
  if (category) query = query.eq('category', category)
  if (search)   query = query.or(`title.ilike.%${search}%,company.ilike.%${search}%,description.ilike.%${search}%`)

  const { data, error, count } = await query
  if (error) throw error
  return { jobs: data, total: count, page, limit }
}

/**
 * Activate subscription after Yoco payment
 */
export async function activateSubscription(userId, yocoChargeId, days = 30) {
  const expiresAt = new Date()
  expiresAt.setDate(expiresAt.getDate() + days)

  const [subResult, profileResult] = await Promise.all([
    supabaseAdmin.from('subscriptions').upsert({
      user_id:            userId,
      status:             'active',
      amount:             3000,
      yoco_charge_id:     yocoChargeId,
      current_period_end: expiresAt.toISOString(),
      updated_at:         new Date().toISOString(),
    }, { onConflict: 'user_id' }),

    supabaseAdmin.from('profiles').update({
      subscription_status:     'premium',
      subscription_expires_at: expiresAt.toISOString(),
      updated_at:              new Date().toISOString(),
    }).eq('id', userId),
  ])

  if (subResult.error)     throw new Error(`Sub upsert: ${subResult.error.message}`)
  if (profileResult.error) throw new Error(`Profile update: ${profileResult.error.message}`)

  console.log(`[Supabase] ✅ Subscription activated: ${userId} → ${expiresAt.toISOString()}`)
  return { expiresAt }
}

/**
 * Cancel subscription
 */
export async function cancelSubscription(userId) {
  await Promise.all([
    supabaseAdmin.from('subscriptions')
      .update({ status: 'cancelled', updated_at: new Date().toISOString() })
      .eq('user_id', userId),
    supabaseAdmin.from('profiles')
      .update({ subscription_status: 'free', updated_at: new Date().toISOString() })
      .eq('id', userId),
  ])
  console.log(`[Supabase] 🔴 Subscription cancelled: ${userId}`)
}

/**
 * Get user's subscription status
 */
export async function getSubscriptionStatus(userId) {
  const { data, error } = await supabaseAdmin
    .from('subscriptions')
    .select('status, current_period_end, amount')
    .eq('user_id', userId)
    .single()

  if (error || !data) return { status: 'free', expiresAt: null }

  // Auto-expire if past end date
  if (data.status === 'active' && new Date(data.current_period_end) < new Date()) {
    await supabaseAdmin.from('subscriptions')
      .update({ status: 'expired' }).eq('user_id', userId)
    await supabaseAdmin.from('profiles')
      .update({ subscription_status: 'free' }).eq('id', userId)
    return { status: 'expired', expiresAt: data.current_period_end }
  }

  return { status: data.status, expiresAt: data.current_period_end, amount: data.amount }
}

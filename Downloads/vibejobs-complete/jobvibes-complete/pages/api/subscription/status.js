/**
 * JobVibes ZA — Subscription Status
 * GET /api/subscription/status
 *
 * Frontend calls this to check: is the current user a paid subscriber?
 *
 * Returns:
 *   { status: 'active' | 'free' | 'expired' | 'cancelled', expiresAt: ISO string | null }
 */

// const { supabaseAdmin } = require('../../lib/supabaseServer')

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' })
  }

  // ── STEP 1: Get authenticated user from Supabase session ──
  // In Next.js with Supabase Auth, read the session cookie:
  //
  // const { createServerClient } = require('@supabase/ssr')
  // const supabase = createServerClient(
  //   process.env.NEXT_PUBLIC_SUPABASE_URL,
  //   process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  //   { cookies: { get: (name) => req.cookies[name] } }
  // )
  // const { data: { user } } = await supabase.auth.getUser()
  //
  // if (!user) {
  //   return res.status(401).json({ error: 'Not authenticated' })
  // }

  // ── STEP 2: Query subscriptions table ─────────────────────
  //
  // const { data: sub, error } = await supabaseAdmin
  //   .from('subscriptions')
  //   .select('status, current_period_end, amount')
  //   .eq('user_id', user.id)
  //   .order('created_at', { ascending: false })
  //   .limit(1)
  //   .single()
  //
  // if (error || !sub) {
  //   return res.status(200).json({ status: 'free', expiresAt: null })
  // }
  //
  // // Check if subscription has expired even though status says active
  // const now = new Date()
  // const expires = new Date(sub.current_period_end)
  // const isExpired = expires < now
  //
  // if (isExpired && sub.status === 'active') {
  //   // Auto-expire in database
  //   await supabaseAdmin
  //     .from('subscriptions')
  //     .update({ status: 'expired' })
  //     .eq('user_id', user.id)
  //
  //   await supabaseAdmin
  //     .from('profiles')
  //     .update({ subscription_status: 'free' })
  //     .eq('id', user.id)
  //
  //   return res.status(200).json({ status: 'expired', expiresAt: sub.current_period_end })
  // }
  //
  // return res.status(200).json({
  //   status:    sub.status,
  //   expiresAt: sub.current_period_end,
  //   amount:    sub.amount,
  // })

  // ── MOCK RESPONSE (replace with real logic above) ──────────
  return res.status(200).json({
    status:    'active',
    expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
    amount:    3000,
  })
}

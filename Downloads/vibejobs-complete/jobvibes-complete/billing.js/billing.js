/**
 * VibeJobz — Billing Portal
 * GET /api/yoco/billing
 * Headers: { Authorization: Bearer <access_token> }
 * Returns subscription details and payment history from Supabase
 */
import { createClient } from '@supabase/supabase-js'

export default async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' })

  // Auth check
  const token = req.headers.authorization?.replace('Bearer ', '')
  if (!token) return res.status(401).json({ error: 'Unauthorised' })

  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_KEY
  )

  // Get user from token
  const { data: { user }, error: authError } = await supabase.auth.getUser(token)
  if (authError || !user) return res.status(401).json({ error: 'Invalid token' })

  // Get subscription record
  const { data: sub, error: subError } = await supabase
    .from('subscriptions')
    .select('*')
    .eq('user_id', user.id)
    .single()

  if (subError || !sub) {
    return res.status(200).json({
      status: 'inactive',
      plan: 'free',
      next_billing_date: null,
      payments: [],
    })
  }

  // Get payment history
  const { data: payments } = await supabase
    .from('payments')
    .select('*')
    .eq('user_id', user.id)
    .order('created_at', { ascending: false })
    .limit(10)

  return res.status(200).json({
    status: sub.status,
    plan: sub.plan || 'pro',
    next_billing_date: sub.next_billing_date,
    cancelled_at: sub.cancelled_at || null,
    payments: payments || [],
  })
}

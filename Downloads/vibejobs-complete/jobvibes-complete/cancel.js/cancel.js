/**
 * VibeJobz — Cancel Subscription
 * POST /api/yoco/cancel
 * Headers: { Authorization: Bearer <access_token> }
 */
import { createClient } from '@supabase/supabase-js'

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })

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

  // Get their subscription record
  const { data: sub, error: subError } = await supabase
    .from('subscriptions')
    .select('*')
    .eq('user_id', user.id)
    .single()

  if (subError || !sub) return res.status(404).json({ error: 'No active subscription found' })

  // If they have a Yoco subscription token, cancel it via Yoco API
  if (sub.yoco_token) {
    try {
      const yocoRes = await fetch(`https://payments.yoco.com/api/subscriptions/${sub.yoco_token}/cancel`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${process.env.YOCO_SECRET_KEY}`,
          'Content-Type': 'application/json',
        },
      })

      if (!yocoRes.ok) {
        const yocoErr = await yocoRes.json()
        console.error('[Yoco cancel error]', yocoErr)
        // Continue to update Supabase even if Yoco fails
      }
    } catch (err) {
      console.error('[Yoco cancel fetch error]', err.message)
    }
  }

  // Update Supabase subscription status to cancelled
  const { error: updateError } = await supabase
    .from('subscriptions')
    .update({
      status: 'cancelled',
      cancelled_at: new Date().toISOString(),
    })
    .eq('user_id', user.id)

  if (updateError) return res.status(500).json({ error: 'Failed to update subscription' })

  return res.status(200).json({ success: true, message: 'Subscription cancelled successfully' })
}

/**
 * VibeJobz — Save / Unsave a Job
 * POST /api/saved/toggle
 * Headers: Authorization: Bearer <access_token>
 * Body: { jobId }
 */
import { supabaseAdmin } from '../../lib/supabaseAdmin.js'
import { createClient } from '@supabase/supabase-js'

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })

  // Get user from token
  const token = (req.headers.authorization || '').replace('Bearer ', '')
  if (!token) return res.status(401).json({ error: 'No token provided' })

  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)
  const { data: { user }, error: authError } = await supabase.auth.getUser(token)
  if (authError || !user) return res.status(401).json({ error: 'Invalid token' })

  const { jobId } = req.body
  if (!jobId) return res.status(400).json({ error: 'jobId is required' })

  // Check if already saved
  const { data: existing } = await supabaseAdmin
    .from('saved_jobs').select('id').eq('user_id', user.id).eq('job_id', jobId).single()

  if (existing) {
    await supabaseAdmin.from('saved_jobs').delete().eq('user_id', user.id).eq('job_id', jobId)
    return res.status(200).json({ saved: false, message: 'Job removed from saved' })
  } else {
    await supabaseAdmin.from('saved_jobs').insert({ user_id: user.id, job_id: jobId })
    return res.status(200).json({ saved: true, message: 'Job saved' })
  }
}

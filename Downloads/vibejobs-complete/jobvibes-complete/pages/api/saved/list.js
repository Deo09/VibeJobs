/**
 * VibeJobz — Get Saved Jobs
 * GET /api/saved/list
 * Headers: Authorization: Bearer <access_token>
 */
import { supabaseAdmin } from '../../lib/supabaseAdmin.js'
import { createClient } from '@supabase/supabase-js'

export default async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' })

  const token = (req.headers.authorization || '').replace('Bearer ', '')
  if (!token) return res.status(401).json({ error: 'No token provided' })

  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)
  const { data: { user }, error } = await supabase.auth.getUser(token)
  if (error || !user) return res.status(401).json({ error: 'Invalid token' })

  const { data: savedJobs } = await supabaseAdmin
    .from('saved_jobs')
    .select('job_id, created_at, jobs(*)')
    .eq('user_id', user.id)
    .order('created_at', { ascending: false })

  return res.status(200).json({ savedJobs: savedJobs || [] })
}

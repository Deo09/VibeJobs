/**
 * VibeJobz — Sign Up
 * POST /api/auth/signup
 * Body: { email, password, fullName, phone?, popiConsent }
 */
import { supabaseAdmin } from '../../../lib/supabaseAdmin.js'

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  const { email, password, fullName, phone, popiConsent } = req.body
  if (!email || !password || !fullName) return res.status(400).json({ error: 'email, password and fullName are required' })
  if (!popiConsent) return res.status(400).json({ error: 'POPI Act consent is required' })
  if (password.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters' })

  const { data: authData, error: authError } = await supabaseAdmin.auth.admin.createUser({
    email, password,
    email_confirm: false,
    user_metadata: { full_name: fullName, phone: phone || null },
  })
  if (authError) {
    const msg = authError.message.includes('already registered') ? 'An account with this email already exists' : authError.message
    return res.status(400).json({ error: msg })
  }

  await supabaseAdmin.from('profiles').upsert({
    id: authData.user.id, email, full_name: fullName, phone: phone || null,
    popi_consented: true, popi_consented_at: new Date().toISOString(),
    subscription_status: 'free', created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
  }, { onConflict: 'id' })

  return res.status(201).json({ message: 'Account created. Please check your email to verify.', userId: authData.user.id })
}

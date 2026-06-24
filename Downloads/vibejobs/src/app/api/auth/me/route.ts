import { NextRequest, NextResponse } from 'next/server'
import { supabase } from '@/lib/supabase'

export async function GET(req: NextRequest) {
  const token = req.cookies.get('sb-token')?.value
  if (!token) return NextResponse.json({ user: null })

  const { data: { user }, error } = await supabase.auth.getUser(token)
  if (error || !user) return NextResponse.json({ user: null })

  const { data: profile } = await supabase
    .from('profiles')
    .select('plan, trial_expires_at, province')
    .eq('id', user.id)
    .single()

  const trialExpired =
    profile?.plan === 'trial' &&
    profile?.trial_expires_at &&
    new Date(profile.trial_expires_at) < new Date()

  return NextResponse.json({
    user: {
      id:           user.id,
      email:        user.email,
      plan:         profile?.plan ?? 'trial',
      province:     profile?.province ?? 'All Provinces',
      trialExpired: trialExpired ?? false,
    }
  })
}
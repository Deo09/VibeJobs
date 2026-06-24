import { NextRequest, NextResponse } from 'next/server'
import { supabase } from '@/lib/supabase'

export async function POST(req: NextRequest) {
  const { email, password, phone } = await req.json()

  const { data, error } = await supabase.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { phone }
  })

  if (error) return NextResponse.json({ error: error.message }, { status: 400 })

  const { data: session, error: signInErr } = await supabase.auth.signInWithPassword({ email, password })
  if (signInErr) return NextResponse.json({ error: signInErr.message }, { status: 400 })

  const res = NextResponse.json({ success: true })
  res.cookies.set('sb-token', session.session!.access_token, {
    httpOnly: true, secure: true, sameSite: 'lax', maxAge: 60 * 60 * 24 * 7
  })
  return res
}
import { NextRequest, NextResponse } from 'next/server'
import { supabase } from '@/lib/supabase'

export async function POST(req: NextRequest) {
  const token = req.cookies.get('sb-token')?.value
  if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: { user } } = await supabase.auth.getUser(token)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { token: yocoToken } = await req.json()

  const yocoRes = await fetch('https://online.yoco.com/v1/charges/', {
    method: 'POST',
    headers: {
      'X-Auth-Secret-Key': process.env.YOCO_SECRET_KEY!,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      token:         yocoToken,
      amountInCents: 3000,
      currency:      'ZAR',
    }),
  })

  const yocoData = await yocoRes.json()

  if (!yocoRes.ok || yocoData.error) {
    return NextResponse.json({ error: yocoData.error?.message || 'Payment failed' }, { status: 400 })
  }

  await supabase.from('subscriptions').insert({
    user_id:      user.id,
    yoco_token:   yocoToken,
    amount_cents: 3000,
    status:       'paid',
    paid_at:      new Date().toISOString(),
  })

  await supabase.from('profiles').update({
    plan:          'paid',
    subscribed_at: new Date().toISOString(),
  }).eq('id', user.id)

  return NextResponse.json({ success: true })
}
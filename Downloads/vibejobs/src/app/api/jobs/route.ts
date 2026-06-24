import { NextRequest, NextResponse } from 'next/server'
import { supabase } from '@/lib/supabase'

export async function GET(req: NextRequest) {
  const token = req.cookies.get('sb-token')?.value
  if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: { user } } = await supabase.auth.getUser(token)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: profile } = await supabase
    .from('profiles').select('plan, trial_expires_at').eq('id', user.id).single()

  const trialExpired =
    profile?.plan === 'trial' &&
    profile?.trial_expires_at &&
    new Date(profile.trial_expires_at) < new Date()

  if (trialExpired) {
    return NextResponse.json({ error: 'Trial expired' }, { status: 402 })
  }

  const province = req.nextUrl.searchParams.get('province') || 'All Provinces'

  let query = supabase
    .from('jobs')
    .select('id, title, company, location, province, url, job_type, category, posted_at, salary_min, salary_max')
    .eq('is_active', true)
    .order('posted_at', { ascending: false })
    .limit(200)

  if (province !== 'All Provinces') {
    query = query.eq('province', province)
  }

  const { data: jobs, error } = await query
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const grouped = groupByCategory(jobs || [])
  return NextResponse.json(grouped)
}

function groupByCategory(jobs: any[]) {
  const map: Record<string, any> = {}
  for (const job of jobs) {
    const cat = job.category || 'General'
    if (!map[cat]) map[cat] = { title: cat, items: [] }
    map[cat].items.push({
      title: job.title,
      desc:  `${job.company || 'Company'} · ${job.location || ''}`,
      url:   job.url,
      type:  job.job_type,
    })
  }
  return Object.values(map)
}
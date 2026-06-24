/**
 * VibeJobz — Manual Job Sync Test Script
 *
 * Run locally to test Adzuna + JSearch + Supabase wiring
 * before relying on the hourly cron job.
 *
 * Usage:
 *   node scripts/test-sync.js
 *
 * Requires .env.local with all variables set (see .env.example)
 */

require('dotenv').config({ path: '.env.local' })

async function main() {
  console.log('🧪 VibeJobz — Manual Sync Test\n')

  console.log('1️⃣  Testing Adzuna API (Gauteng only)...')
  try {
    const { fetchAdzunaProvince } = await import('../lib/adzuna.js')
    const jobs = await fetchAdzunaProvince('Gauteng', 1, 5)
    console.log(`   ✅ Fetched ${jobs.length} jobs from Adzuna`)
    if (jobs[0]) console.log(`   Sample: "${jobs[0].title}" at ${jobs[0].company}`)
  } catch (err) {
    console.error(`   ❌ Adzuna failed: ${err.message}`)
  }

  console.log()
  console.log('2️⃣  Testing JSearch API (1 query)...')
  try {
    const { fetchJSearchQuery } = await import('../lib/jsearch.js')
    const jobs = await fetchJSearchQuery('jobs in Johannesburg South Africa', 1)
    console.log(`   ✅ Fetched ${jobs.length} jobs from JSearch`)
    if (jobs[0]) console.log(`   Sample: "${jobs[0].title}" at ${jobs[0].company}`)
  } catch (err) {
    console.error(`   ❌ JSearch failed: ${err.message}`)
  }

  console.log()
  console.log('3️⃣  Testing Supabase connection...')
  try {
    const { supabaseAdmin } = await import('../lib/supabaseAdmin.js')
    const { count, error } = await supabaseAdmin
      .from('jobs')
      .select('*', { count: 'exact', head: true })
    if (error) throw error
    console.log(`   ✅ Connected. Current jobs in DB: ${count}`)
  } catch (err) {
    console.error(`   ❌ Supabase failed: ${err.message}`)
  }

  console.log('\n✅ Test complete. If all 3 passed, the hourly sync will work.')
}

main().catch(err => {
  console.error('Fatal error:', err)
  process.exit(1)
})

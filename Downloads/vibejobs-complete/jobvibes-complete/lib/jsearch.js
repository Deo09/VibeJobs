/**
 * VibeJobz - JSearch API Client (via RapidAPI)
 * lib/jsearch.js
 *
 * Fetches SA jobs from JSearch for all 9 provinces.
 * Docs: https://rapidapi.com/letscrape-6bRBa3QguO5/api/jsearch
 *
 * ENV:
 *   RAPIDAPI_KEY = your key from rapidapi.com
 */

const RAPIDAPI_KEY  = process.env.RAPIDAPI_KEY
const RAPIDAPI_HOST = 'jsearch.p.rapidapi.com'

const SA_QUERIES = [
  'jobs in Johannesburg South Africa',
  'jobs in Cape Town South Africa',
  'jobs in Durban South Africa',
  'jobs in Pretoria South Africa',
  'jobs in Port Elizabeth South Africa',
  'learnerships South Africa 2026',
  'remote jobs South Africa',
  'entry level jobs South Africa',
  'graduate jobs South Africa',
]

const PROVINCE_MAP = {
  'johannesburg': 'Gauteng',
  'pretoria':     'Gauteng',
  'sandton':      'Gauteng',
  'midrand':      'Gauteng',
  'soweto':       'Gauteng',
  'cape town':    'Western Cape',
  'stellenbosch': 'Western Cape',
  'durban':       'KwaZulu-Natal',
  'pietermaritzburg': 'KwaZulu-Natal',
  'port elizabeth': 'Eastern Cape',
  'gqeberha':     'Eastern Cape',
  'east london':  'Eastern Cape',
  'polokwane':    'Limpopo',
  'nelspruit':    'Mpumalanga',
  'mbombela':     'Mpumalanga',
  'klerksdorp':   'North West',
  'rustenburg':   'North West',
  'bloemfontein': 'Free State',
  'kimberley':    'Northern Cape',
}

/**
 * Fetch one query from JSearch
 */
export async function fetchJSearchQuery(query, page = 1) {
  const url = new URL(`https://${RAPIDAPI_HOST}/search`)
  url.searchParams.set('query',     query)
  url.searchParams.set('page',      String(page))
  url.searchParams.set('num_pages', '1')
  url.searchParams.set('date_posted', 'week')

  const res = await fetch(url.toString(), {
    headers: {
      'x-rapidapi-key':  RAPIDAPI_KEY,
      'x-rapidapi-host': RAPIDAPI_HOST,
    },
    signal: AbortSignal.timeout(20000),
  })

  if (!res.ok) {
    const body = await res.text().catch(() => '')
    throw new Error(`JSearch HTTP ${res.status}: ${body.slice(0, 200)}`)
  }

  const data = await res.json()
  return normaliseJSearchJobs(data.data || [])
}

/**
 * Fetch all SA queries from JSearch
 * Respects RapidAPI rate limits with delays
 */
export async function fetchAllJSearchJobs() {
  const results = { jobs: [], errors: [] }

  for (const query of SA_QUERIES) {
    try {
      const jobs = await fetchJSearchQuery(query, 1)
      results.jobs.push(...jobs)
      console.log(`[JSearch] "${query}" - ${jobs.length} jobs`)
      await sleep(1200) // Respect rate limits (free tier = 10 req/s)
    } catch (err) {
      results.errors.push(`JSearch "${query}": ${err.message}`)
      console.error(`[JSearch]`, err.message)
    }
  }

  // Deduplicate by external_id
  const seen = new Set()
  results.jobs = results.jobs.filter(j => {
    if (seen.has(j.external_id)) return false
    seen.add(j.external_id)
    return true
  })

  return results
}

/**
 * Normalise JSearch job objects to our DB schema
 */
function normaliseJSearchJobs(raw) {
  return raw
    .filter(j => j.job_id && j.job_title)
    .map(j => ({
      external_id:  `jsearch_${j.job_id}`,
      source:       'jsearch',
      title:        j.job_title,
      company:      j.employer_name || 'Unknown',
      location:     buildLocation(j),
      province:     detectProvince(j),
      description:  (j.job_description || '').slice(0, 2000),
      salary_min:   j.job_min_salary || null,
      salary_max:   j.job_max_salary || null,
      job_type:     mapEmploymentType(j.job_employment_type),
      url:          j.job_apply_link || j.job_google_link,
      logo_url:     j.employer_logo || null,
      category:     detectCategory(j.job_title, j.job_description),
      remote:       j.job_is_remote || isRemote(j.job_title, j.job_description),
      posted_at:    j.job_posted_at_datetime_utc || new Date().toISOString(),
      is_active:    true,
    }))
}

function buildLocation(j) {
  return [j.job_city, j.job_state, j.job_country]
    .filter(Boolean).join(', ') || 'South Africa'
}

function detectProvince(j) {
  const city  = (j.job_city  || '').toLowerCase()
  const state = (j.job_state || '').toLowerCase()
  const text  = city + ' ' + state

  for (const [key, province] of Object.entries(PROVINCE_MAP)) {
    if (text.includes(key)) return province
  }

  if (state.includes('gauteng'))       return 'Gauteng'
  if (state.includes('western cape'))  return 'Western Cape'
  if (state.includes('kwazulu'))       return 'KwaZulu-Natal'
  if (state.includes('eastern cape'))  return 'Eastern Cape'
  if (state.includes('limpopo'))       return 'Limpopo'
  if (state.includes('mpumalanga'))    return 'Mpumalanga'
  if (state.includes('north west'))    return 'North West'
  if (state.includes('free state'))    return 'Free State'
  if (state.includes('northern cape')) return 'Northern Cape'

  return 'Gauteng'
}

function mapEmploymentType(type) {
  const t = (type || '').toUpperCase()
  if (t.includes('FULLTIME') || t === 'FULL_TIME') return 'Full-time'
  if (t.includes('PARTTIME') || t === 'PART_TIME') return 'Part-time'
  if (t.includes('CONTRACT'))                       return 'Contract'
  if (t.includes('INTERN'))                         return 'Internship'
  if (t.includes('TEMPORARY'))                      return 'Contract'
  return 'Full-time'
}

function detectCategory(title, desc) {
  const text = ((title || '') + ' ' + (desc || '')).toLowerCase()
  if (text.match(/develop|software|engineer|code|program|devops|cloud|data|python|java|react|node/)) return 'Tech'
  if (text.match(/nurse|doctor|medical|health|clinical|pharmacy/))  return 'Healthcare'
  if (text.match(/account|finance|audit|tax|bookkeep|cfo|cfin/))    return 'Finance'
  if (text.match(/teach|educat|tutor|school|lecturer/))             return 'Education'
  if (text.match(/sales|marketing|brand|digital|seo|social/))      return 'Sales'
  if (text.match(/admin|secretary|receptionist|office|clerk/))      return 'Admin'
  if (text.match(/retail|store|shop|cashier|merchandis/))           return 'Retail'
  if (text.match(/driver|logistics|warehouse|dispatch|delivery/))   return 'Logistics'
  if (text.match(/construction|civil|site|plumb|electric|artisan/)) return 'Construction'
  if (text.match(/learn|bursary|internship|graduate|trainee/))      return 'Learnership'
  return 'General'
}

function isRemote(title, desc) {
  const text = ((title || '') + ' ' + (desc || '')).toLowerCase()
  return text.includes('remote') || text.includes('work from home') || text.includes('wfh')
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)) }


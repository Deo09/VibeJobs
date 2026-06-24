/**
 * VibeJobz — Adzuna API Client
 * lib/adzuna.js
 *
 * Fetches SA jobs from Adzuna for all 9 provinces.
 * Docs: https://developer.adzuna.com/activedocs
 *
 * ENV:
 *   ADZUNA_APP_ID  = 31365bbc
 *   ADZUNA_APP_KEY = d65cdcfe16c2f4ca...
 */

const APP_ID  = process.env.ADZUNA_APP_ID
const APP_KEY = process.env.ADZUNA_APP_KEY

const PROVINCES = [
  'Gauteng',
  'Western Cape',
  'KwaZulu-Natal',
  'Eastern Cape',
  'Limpopo',
  'Mpumalanga',
  'North West',
  'Free State',
  'Northern Cape',
]

const CATEGORY_MAP = {
  'it-jobs':                 'Tech',
  'engineering-jobs':        'Engineering',
  'accounting-finance-jobs': 'Finance',
  'healthcare-nursing-jobs': 'Healthcare',
  'sales-jobs':              'Sales',
  'admin-jobs':              'Admin',
  'retail-jobs':             'Retail',
  'teaching-jobs':           'Education',
  'hospitality-catering-jobs': 'Hospitality',
  'construction-jobs':       'Construction',
}

/**
 * Fetch jobs for a single province from Adzuna
 * @param {string} province
 * @param {number} page     - 1-indexed
 * @param {number} results  - results per page (max 50)
 */
export async function fetchAdzunaProvince(province, page = 1, results = 50) {
  const url = new URL('https://api.adzuna.com/v1/api/jobs/za/search/' + page)
  url.searchParams.set('app_id',          APP_ID)
  url.searchParams.set('app_key',         APP_KEY)
  url.searchParams.set('results_per_page', String(results))
  url.searchParams.set('where',           province)
  url.searchParams.set('content-type',    'application/json')
  url.searchParams.set('sort_by',         'date')

  const res = await fetch(url.toString(), {
    headers: { 'Accept': 'application/json' },
    signal: AbortSignal.timeout(15000),
  })

  if (!res.ok) {
    const body = await res.text().catch(() => '')
    throw new Error(`Adzuna HTTP ${res.status} for ${province}: ${body.slice(0, 200)}`)
  }

  const data = await res.json()
  return normaliseAdzunaJobs(data.results || [], province)
}

/**
 * Fetch jobs for ALL 9 provinces
 * @returns {{ jobs: Array, errors: Array }}
 */
export async function fetchAllAdzunaJobs() {
  const results = { jobs: [], errors: [] }

  // Run provinces in parallel (3 at a time to avoid rate limits)
  const chunks = chunk(PROVINCES, 3)
  for (const batch of chunks) {
    const settled = await Promise.allSettled(
      batch.map(p => fetchAdzunaProvince(p, 1, 50))
    )
    settled.forEach((r, i) => {
      if (r.status === 'fulfilled') {
        results.jobs.push(...r.value)
      } else {
        results.errors.push(`Adzuna ${batch[i]}: ${r.reason?.message}`)
        console.error(`[Adzuna] ${batch[i]}:`, r.reason?.message)
      }
    })
    // Small delay between batches
    await sleep(500)
  }

  return results
}

/**
 * Normalise Adzuna job objects to our DB schema
 */
function normaliseAdzunaJobs(raw, province) {
  return raw.map(j => ({
    external_id:  `adzuna_${j.id}`,
    source:       'adzuna',
    title:        cleanText(j.title),
    company:      j.company?.display_name || 'Unknown',
    location:     j.location?.display_name || province,
    province:     province,
    description:  cleanText(j.description),
    salary_min:   j.salary_min   ? Math.round(j.salary_min)   : null,
    salary_max:   j.salary_max   ? Math.round(j.salary_max)   : null,
    job_type:     mapJobType(j.contract_time, j.contract_type),
    url:          j.redirect_url,
    logo_url:     null,
    category:     CATEGORY_MAP[j.category?.tag] || j.category?.label || 'General',
    remote:       isRemote(j.title, j.description),
    posted_at:    j.created || new Date().toISOString(),
    is_active:    true,
  }))
}

function mapJobType(contractTime, contractType) {
  if (contractTime === 'full_time')  return 'Full-time'
  if (contractTime === 'part_time')  return 'Part-time'
  if (contractType === 'contract')   return 'Contract'
  if (contractType === 'permanent')  return 'Full-time'
  return 'Full-time'
}

function isRemote(title = '', desc = '') {
  const text = (title + ' ' + desc).toLowerCase()
  return text.includes('remote') || text.includes('work from home') || text.includes('wfh')
}

function cleanText(str = '') {
  return str.replace(/<[^>]*>/g, '').replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').trim()
}

function chunk(arr, size) {
  return Array.from({ length: Math.ceil(arr.length / size) }, (_, i) => arr.slice(i * size, i * size + size))
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)) }

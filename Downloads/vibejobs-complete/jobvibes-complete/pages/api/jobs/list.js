/**
 * VibeJobz — Live Jobs List Endpoint
 * GET /api/jobs/list
 *
 * Query params:
 *   province  - filter by province
 *   type      - Full-time | Part-time | Contract | Learnership | Remote
 *   category  - Tech | Finance | Healthcare | etc.
 *   search    - keyword search
 *   page      - page number (default 1)
 *   limit     - results per page (default 20, max 50)
 *
 * This is what the frontend calls to load LIVE jobs from Supabase.
 * Replace the static JOBS array in index.html with this API call.
 */

import { getJobs } from '../../../lib/supabaseAdmin.js'

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' })
  }

  // Cache for 5 minutes (CDN-friendly)
  res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=600')

  const {
    province,
    type,
    category,
    search,
    page  = '1',
    limit = '20',
  } = req.query

  const pageNum  = Math.max(1, parseInt(page))
  const limitNum = Math.min(50, Math.max(1, parseInt(limit)))

  try {
    const result = await getJobs({
      province:  province || null,
      type:      type     || null,
      category:  category || null,
      search:    search   || null,
      page:      pageNum,
      limit:     limitNum,
    })

    return res.status(200).json({
      jobs:     result.jobs,
      total:    result.total,
      page:     pageNum,
      limit:    limitNum,
      pages:    Math.ceil(result.total / limitNum),
    })
  } catch (err) {
    console.error('[Jobs List]', err.message)
    return res.status(500).json({ error: 'Failed to fetch jobs' })
  }
}

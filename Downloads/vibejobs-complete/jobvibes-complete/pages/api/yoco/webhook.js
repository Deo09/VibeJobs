/**
 * JobVibes ZA — Yoco Webhook Handler
 * POST /api/yoco/webhook
 *
 * Yoco calls this URL after every payment event.
 * This is the critical bridge between Yoco payment → Supabase subscription.
 *
 * Configure in Yoco Dashboard → Developers → Webhooks:
 *   URL:    https://jobvibes.co.za/api/yoco/webhook
 *   Events: payment.succeeded | payment.failed | refund.succeeded
 *
 * Deployed service ID: jobvibes_yoco_webhook_cf5fdbfe
 * Live URL: https://runtime.codewords.ai/jobvibes_yoco_webhook_cf5fdbfe
 */

// ── ENVIRONMENT VARIABLES REQUIRED ────────────────────────────
// YOCO_WEBHOOK_SECRET=<get from Yoco Dashboard after adding webhook>
// SUPABASE_SERVICE_KEY=sb_secret_y51fVM...

const crypto = require('crypto')
const { activateSubscription, cancelSubscription } = require('../../lib/supabaseServer')

const YOCO_WEBHOOK_SECRET = process.env.YOCO_WEBHOOK_SECRET

/**
 * Verify the webhook signature from Yoco
 * Prevents fake webhook calls from bad actors
 */
function verifyYocoSignature(rawBody, signatureHeader) {
  if (!YOCO_WEBHOOK_SECRET) {
    console.warn('[Webhook] YOCO_WEBHOOK_SECRET not set — skipping verification (NOT safe for production!)')
    return true
  }
  const expected = crypto
    .createHmac('sha256', YOCO_WEBHOOK_SECRET)
    .update(rawBody, 'utf8')
    .digest('hex')
  return crypto.timingSafeEqual(
    Buffer.from(expected, 'hex'),
    Buffer.from(signatureHeader || '', 'hex')
  )
}

/**
 * Next.js API Route
 * IMPORTANT: Disable body parser so we can read raw body for signature verification
 */
export const config = {
  api: { bodyParser: false },
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' })
  }

  // ── STEP 1: Read raw body ──────────────────────────────────
  const rawBody = await new Promise((resolve, reject) => {
    let data = ''
    req.on('data', chunk => (data += chunk))
    req.on('end', () => resolve(data))
    req.on('error', reject)
  })

  // ── STEP 2: Verify Yoco signature ─────────────────────────
  const signature = req.headers['x-yoco-signature'] || ''
  if (!verifyYocoSignature(rawBody, signature)) {
    console.error('[Webhook] Invalid signature — rejecting request')
    return res.status(401).json({ error: 'Invalid signature' })
  }

  // ── STEP 3: Parse event ────────────────────────────────────
  let event
  try {
    event = JSON.parse(rawBody)
  } catch {
    return res.status(400).json({ error: 'Invalid JSON body' })
  }

  console.log(`[Webhook] Received event: ${event.type}`, event.id)

  // ── STEP 4: Handle events ──────────────────────────────────
  try {
    switch (event.type) {

      // ── Payment succeeded → activate subscription ──────────
      case 'payment.succeeded': {
        const charge   = event.payload           // Yoco charge object
        const metadata = charge.metadata || {}
        const userId   = metadata.userId
        const chargeId = charge.id

        if (!userId) {
          console.error('[Webhook] payment.succeeded — no userId in metadata')
          return res.status(200).json({ received: true, warning: 'no userId' })
        }

        await activateSubscription(userId, chargeId, 30)
        console.log(`[Webhook] ✅ Subscription activated — userId: ${userId}, chargeId: ${chargeId}`)
        break
      }

      // ── Payment failed → log only, no action needed ────────
      case 'payment.failed': {
        const metadata = event.payload?.metadata || {}
        console.warn(`[Webhook] ⚠️ Payment failed — userId: ${metadata.userId}`)
        // Optionally send user an email here
        break
      }

      // ── Refund → cancel/pause subscription ────────────────
      case 'refund.succeeded': {
        const metadata = event.payload?.metadata || {}
        const userId   = metadata.userId
        if (userId) {
          await cancelSubscription(userId)
          console.log(`[Webhook] 🔴 Subscription cancelled due to refund — userId: ${userId}`)
        }
        break
      }

      default:
        console.log(`[Webhook] Unhandled event type: ${event.type}`)
    }

    // Always return 200 so Yoco doesn't retry
    return res.status(200).json({ received: true })

  } catch (err) {
    console.error('[Webhook] Handler error:', err)
    // Still return 200 — Yoco retries on non-200, which could cause duplicates
    return res.status(200).json({ received: true, error: 'Handler error — check logs' })
  }
}

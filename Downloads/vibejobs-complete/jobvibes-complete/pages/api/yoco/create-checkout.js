/**
 * JobVibes ZA — Yoco Create Checkout
 * POST /api/yoco/create-checkout
 *
 * Flow:
 *   User clicks "Subscribe R30"
 *   → Frontend POSTs to this endpoint with userId + email
 *   → We call Yoco API to create a payment session
 *   → Return checkoutUrl to frontend
 *   → Redirect user to Yoco-hosted payment page
 *   → On success, Yoco calls our webhook (/api/yoco/webhook)
 *
 * Yoco API Docs: https://developer.yoco.com/online/resources/integration-cards
 */

// ── ENVIRONMENT VARIABLES REQUIRED ────────────────────────────
// YOCO_SECRET_KEY=sk_live_fb2382a3...        (server-side only)
// NEXT_PUBLIC_APP_URL=https://jobvibes.co.za

const YOCO_SECRET_KEY = process.env.YOCO_SECRET_KEY
const APP_URL         = process.env.NEXT_PUBLIC_APP_URL || 'https://jobvibes.co.za'

/**
 * Next.js API Route Handler
 * File: pages/api/yoco/create-checkout.js  (Pages Router)
 *   OR: app/api/yoco/create-checkout/route.js (App Router — see bottom)
 */
export default async function handler(req, res) {
  // Only allow POST
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' })
  }

  const { userId, email } = req.body

  if (!userId || !email) {
    return res.status(400).json({ error: 'userId and email are required' })
  }

  try {
    // ── STEP 1: Create Yoco Checkout Session ──────────────────
    const yocoResponse = await fetch('https://payments.yoco.com/api/checkouts', {
      method: 'POST',
      headers: {
        'Content-Type':  'application/json',
        'Authorization': `Bearer ${YOCO_SECRET_KEY}`,
      },
      body: JSON.stringify({
        amount:   3000,        // Amount in cents → R30.00
        currency: 'ZAR',
        successUrl: `${APP_URL}/account?payment=success&userId=${userId}`,
        cancelUrl:  `${APP_URL}/account?payment=cancelled`,
        failureUrl: `${APP_URL}/account?payment=failed`,
        // Metadata is passed back in the webhook — use it to link payment to user
        metadata: {
          userId,
          email,
          plan:    'pro_monthly',
          source:  'jobvibes_za',
        },
      }),
    })

    if (!yocoResponse.ok) {
      const errBody = await yocoResponse.json()
      console.error('[Yoco] Create checkout failed:', errBody)
      return res.status(502).json({ error: 'Yoco checkout creation failed', details: errBody })
    }

    const checkout = await yocoResponse.json()

    // checkout.redirectUrl is where you send the user
    return res.status(200).json({
      checkoutId:  checkout.id,
      checkoutUrl: checkout.redirectUrl,
    })

  } catch (err) {
    console.error('[Yoco] Unexpected error:', err)
    return res.status(500).json({ error: 'Internal server error' })
  }
}

// ── APP ROUTER VERSION (Next.js 13+) ─────────────────────────
// File: app/api/yoco/create-checkout/route.js
//
// import { NextResponse } from 'next/server'
//
// export async function POST(req) {
//   const { userId, email } = await req.json()
//   ... same logic above ...
//   return NextResponse.json({ checkoutId, checkoutUrl })
// }

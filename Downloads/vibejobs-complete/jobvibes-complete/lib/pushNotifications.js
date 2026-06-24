/**
 * JobVibes ZA — Push Notification Registration
 * lib/pushNotifications.js
 *
 * Call registerPush() after user logs in and grants permission.
 * The subscription object gets saved to Supabase push_subscriptions table.
 *
 * Setup:
 *   1. Generate VAPID keys: npx web-push generate-vapid-keys
 *   2. Add to .env:  NEXT_PUBLIC_VAPID_PUBLIC_KEY=...
 *                    VAPID_PRIVATE_KEY=...
 *   3. Call registerPush(userId, province) after login
 */

// Your VAPID public key (safe to expose — goes in browser)
const VAPID_PUBLIC_KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || ''

/**
 * Register this device for push notifications
 * @param {string} userId    - Supabase user ID
 * @param {string} province  - Province to get alerts for (optional)
 */
export async function registerPush(userId, province = null) {
  // Check browser support
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    console.warn('[Push] Browser does not support push notifications')
    return null
  }

  try {
    // Request notification permission
    const permission = await Notification.requestPermission()
    if (permission !== 'granted') {
      console.log('[Push] Permission denied')
      return null
    }

    // Get service worker registration
    const reg = await navigator.serviceWorker.ready

    // Subscribe to push
    const subscription = await reg.pushManager.subscribe({
      userVisibleOnly:      true,
      applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
    })

    // Save subscription to Supabase via API
    const response = await fetch('/api/push/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId,
        subscription: subscription.toJSON(),
        province,
      }),
    })

    if (!response.ok) throw new Error('Failed to save push subscription')

    console.log('[Push] ✅ Registered for push notifications', { province })
    return subscription

  } catch (err) {
    console.error('[Push] Registration failed:', err)
    return null
  }
}

/**
 * Unsubscribe from push notifications
 */
export async function unregisterPush(userId) {
  try {
    const reg = await navigator.serviceWorker.ready
    const sub = await reg.pushManager.getSubscription()
    if (sub) {
      await sub.unsubscribe()
      await fetch('/api/push/unsubscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId, endpoint: sub.endpoint }),
      })
      console.log('[Push] Unsubscribed')
    }
  } catch (err) {
    console.error('[Push] Unsubscribe failed:', err)
  }
}

/**
 * Check if push is currently active
 */
export async function getPushStatus() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return 'unsupported'
  const reg = await navigator.serviceWorker.ready
  const sub = await reg.pushManager.getSubscription()
  return sub ? 'subscribed' : 'unsubscribed'
}

// ── Utility: Convert VAPID key ─────────────────────────────
function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64  = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const raw     = atob(base64)
  return Uint8Array.from([...raw].map(c => c.charCodeAt(0)))
}

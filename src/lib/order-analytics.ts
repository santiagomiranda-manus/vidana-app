// Lightweight GA4 helper for the /order portal funnel.
// Falls back silently when gtag isn't available (e.g. SSR, ad-blockers, unit tests).

type GtagFn = (command: string, eventName: string, params?: Record<string, unknown>) => void;

export type OrderPortalEvent =
  | 'portal_open'
  | 'category_select'
  | 'item_view'
  | 'item_add_to_cart'
  | 'cart_open'
  | 'cart_abandon'
  | 'order_confirm'
  | 'order_repeat'
  | 'restaurant_closed_blocked'
  | 'portal_disabled_seen'
  | 'order_feedback_submitted';

export function trackOrderEvent(
  event: OrderPortalEvent,
  params?: Record<string, unknown>,
): void {
  if (typeof window === 'undefined') return;
  const gtag = (window as unknown as { gtag?: GtagFn }).gtag;
  if (typeof gtag !== 'function') return;
  try {
    gtag('event', event, { event_category: 'order_portal', ...(params ?? {}) });
  } catch {
    // ignore
  }
}

# Order Portal — Best Version (v2 polish + bug pass)

**Status:** Reviewed (CEO + Design + Eng), ready to ship
**Date:** 2026-04-27
**Branch:** main
**Owner:** Santiago
**Scope:** `/order` portal (customer-facing) — bugs, UX, performance, iOS/native feel, accessibility

---

## Why this plan exists

The order portal shipped a redesign on 2026-03-31 (Clean Minimal: photo hero, removed blue gradient, primary blue, sticky search). It works end-to-end but a code audit found a mix of correctness bugs, UX gaps, perf wins, and native-feel polish that's worth a focused pass.

The portal is the only customer-facing surface in the app. Every B2B win (Televisa, future clients) lives or dies on whether the eat-here employees actually use it twice a day. Bar = "feels like a real food app, not a corporate intranet."

This plan groups improvements by **kind**, not file. Each item has severity, evidence (file:line), and a proposed fix. Phases at the bottom say what ships first.

---

## Section 1 — Correctness bugs (ship first)

### 1.1 OrderHeader hardcodes "Abierto" + "15-20 min"
**Severity:** High. Misleads users when restaurant is closed.
**Evidence:** [order-header.tsx:24-37](src/components/order/order-header.tsx#L24)
```tsx
function StatusIndicators(...) {
  return (
    <div ...>
      <Circle className="fill-emerald-500" />
      Abierto       // ← hardcoded
      <Clock /> 15-20 min   // ← hardcoded
```
There's a real `OrderStatusBar` component ([order-status-bar.tsx](src/components/order/order-status-bar.tsx)) that reads `operatingHours` + `estimatedPrepTime` from the company doc. `OrderHeader` is duplicating it with stale strings.
**Fix:** Replace `<StatusIndicators>` with `<OrderStatusBar operatingHours={...} estimatedPrepTime={...} onOpenHoursModal={...} />`. Pass props from `page.tsx`. Delete the hardcoded inline component.

### 1.2 Repeat-order loses modifiers when user had >1 of same item
**Severity:** Medium. Silent data loss on repeat.
**Evidence:** [orders/page.tsx:240](src/app/order/orders/page.tsx#L240)
```ts
selectedModifiers: order.selectedModifiers?.[item.itemId] ?? [],
```
But cart writes the keys as `${itemId}_${idx}` (see [cart/page.tsx:151-164](src/app/order/cart/page.tsx#L151)). So `[itemId]` lookup misses any second instance of the same item.
**Fix:** Iterate `order.items` with index, look up `${item.itemId}_${i}` first, then bare `${item.itemId}` as fallback.

### 1.3 Order number generation can collide
**Severity:** Low after Design-pass downgrade. Two users ordering same second got same `orderNumber`.
**Evidence:** [cart/page.tsx:128](src/app/order/cart/page.tsx#L128)
```ts
const nextOrderNumber = Math.floor(Date.now() / 1000) % 100000;
```
**Fix (Design-pass 2026-04-27):** Drop the modulus. Use `Math.floor(Date.now()) % 1_000_000` — 6-digit display, collisions only at sub-millisecond. Kitchen comanda already sees the full Firestore doc ID, so even a display collision is recoverable. No suffix, no counter doc.

### 1.4 Cart `useEffect` depends on full `cart` object
**Severity:** Low (currently doesn't loop because state already matches). Risk: future change makes it loop.
**Evidence:** [cart/page.tsx:101-105](src/app/order/cart/page.tsx#L101)
```ts
useEffect(() => {
  if (effectivePaymentMethod !== cart.paymentMethod) {
    cart.setPaymentMethod(effectivePaymentMethod);
  }
}, [effectivePaymentMethod, cart]);  // ← cart object changes every render
```
**Fix:** Depend on `[effectivePaymentMethod, cart.paymentMethod]` only. Functions from context are stable (already wrapped in useCallback).

### 1.5 `(company as any)?.heroImageUrl` casts
**Severity:** Low. Tech debt; `heroImageUrl` is now a typed field on `Company`.
**Evidence:** Throughout [order/page.tsx](src/app/order/page.tsx) — multiple `(company as any)` casts.
**Fix:** Strip the casts. TypeScript will compile cleanly since `Company.heroImageUrl?: string` exists ([types.ts:47](src/lib/types.ts#L47)).

### 1.6 Closed-restaurant doesn't block ordering
**Severity:** Medium. UX bug — user assembles cart, hits confirm, order goes through to a closed kitchen.
**Evidence:** No check in [cart/page.tsx handleSubmit](src/app/order/cart/page.tsx#L117).
**Fix:** Read `isRestaurantOpen(operatingHours)` on cart page. If closed, disable "Confirmar orden" with copy "El comedor está cerrado. Programa tu orden para más tarde." and force `scheduleMode='schedule'`.
**Eng-pass (2026-04-27):** Pin `isRestaurantOpen` + `getTodayHours` to `APP_TIMEZONE='America/Mexico_City'` via `formatInTimeZone` — never trust device clock. Defense-in-depth in `firestore.rules`: `match /companies/{companyId}/consumptions/{id} { allow create: if isOrderWithinHours(companyId) || isAdminLevel() }` so a client-clock-tampering customer can't bypass the gate.

### 1.7 Portal-disabled flag is ignored
**Severity:** Medium. Admins can't switch the portal off mid-day.
**Evidence:** `Company.orderPortalEnabled` is typed but never read in [order/page.tsx](src/app/order/page.tsx).
**Fix:** If `orderPortalEnabled === false`, render a polite "El portal está temporalmente inhabilitado" screen + link to /selection. Apply at root of `/order/page.tsx` after company loads.

### 1.8 `successOrderNumber` from URL is trusted blindly
**Severity:** Low. Anyone with the URL pattern fires confetti. No real exploit but cosmetic spam vector.
**Evidence:** [orders/page.tsx:162](src/app/order/orders/page.tsx#L162)
**Fix:** Validate the param against the user's actual orders before showing OrderSuccess.

### 1.9 OrderSuccess timer doesn't clean up on unmount
**Severity:** Low. setTimeout fires after navigate-away.
**Evidence:** [order-success.tsx](src/components/order/order-success.tsx) — auto-dismiss 8s.
**Fix:** Return cleanup from useEffect.

### 1.10 Profile month-orders TZ bug
**Severity:** Low. `new Date(year, month, 1).toISOString()` creates local midnight; user near month boundary may see wrong count.
**Evidence:** [profile/page.tsx:26-29](src/app/order/profile/page.tsx#L26)
**Fix:** Compute month start in `APP_TIMEZONE` via `formatInTimeZone`.

### 1.11 `useIsMobile` SSR mismatch
**Severity:** Low. Hydration warning likely. Item detail sheet renders desktop variant first, then snaps to mobile.
**Evidence:** [item-detail-sheet.tsx](src/components/order/item-detail-sheet.tsx) — `useState(window.innerWidth < 768)` style hook.
**Fix:** Initialize `false`, set true in `useEffect`. Or use `useSyncExternalStore` with matchMedia.

---

## Section 2 — Design / UX upgrades

### 2.1 Hero fallback gradient is off-brand — **PROMOTED TO PHASE A (Design-pass)**
**Issue:** Tan-brown gradient `#c8a882 → #8a6040` doesn't match Vidana blue (`224 76% 48%`). Looks like a generic stock template when no `heroImageUrl` is set. This is the screenshot Televisa procurement sees in their first demo.
**Fix:** Default Vidana-branded illustration + dark overlay so company name still reads. Brand-tinted deep blue gradient acceptable as second fallback.
**Photo / illustration spec (Design-pass add-on):**
- Aspect ratio: 1280×480 (3:1 hero, mobile-safe — top 25% always readable above text)
- Color palette: must allow white text legibility (avg luminance < 50%); apply 30% black overlay if needed
- Crop rule: focal point center-bottom (food on plate), not top (sky/ceiling)
- Quality: ≥85% JPEG, ≤300KB compressed; reject >500KB on upload
- Fallback chain: company.heroImageUrl → branded illustration → blue gradient
- File: `public/order/hero-fallback.svg` (illustration), `public/order/hero-gradient.png` (fallback gradient)

**Evidence:** [menu-hero.tsx](src/components/order/menu-hero.tsx)

### 2.2 Quick-add ignores required modifier groups
**Issue:** Tapping `+` on a card with `minSelections > 0` modifiers adds with empty selection. Skips required choices like "tortilla / sin tortilla."
**Fix:** Detect required modifiers in MenuCard. If present, quick-add opens the detail sheet instead of silently adding.
**Evidence:** [menu-card.tsx](src/components/order/menu-card.tsx)

### 2.3 Cart items can't be edited
**Issue:** Quantity steppers + remove only. Want to change a modifier? Remove and re-add.
**Fix:** Tap row → opens ItemDetailSheet pre-populated. Save replaces the cart entry.

### 2.4 No allergen / dietary tags
**Issue:** B2B comedor has dietary needs (vegetariano, sin gluten, sin lactosa) but neither MenuCard nor ItemDetailSheet shows them.
**Fix:** Add `dietaryTags: string[]` to MenuItem; render small icons (V / GF / LF) on card + sheet. Optional category-level filter.

### 2.5 No favorites
**Issue:** Repeat customers re-find their go-to dish every time. "Pedir de nuevo" surfaces last 5 orders, but a heart-icon shortcut is faster.
**Fix:** `users/{uid}/favoriteItems: string[]` subdoc. Heart on card, "Mis favoritos" filter chip.

### 2.6 No estimated ready-time on cart
**Issue:** Schedule slots show pickup time, but "Ahora" mode shows nothing. Should show `~15-20 min` (from company estimatedPrepTime).
**Fix:** Display under "Cuando lo quieres? Ahora" — "Listo en ~{estimatedPrepTime}".

### 2.7 Order-success has no "see order" CTA
**Issue:** Confetti + auto-dismiss only. User can't tap to view their order detail.
**Fix:** Add prominent "Ver orden" button beneath the success message.

### 2.8 Empty cart has no header
**Issue:** Empty state has no back arrow; user must use bottom nav.
**Fix:** Render the same header (back + "Tu orden") regardless of cart state.

### 2.9 ~~Order detail timeline jumps Recibido → Listo~~ **DROPPED (CEO-pass 2026-04-27)**
**Reason for drop:** "Auto-advance after 2 min" is fake transparency. We don't know the order is actually being prepared. Better to show two honest states (Recibido → Listo) than a fake middle state. Revisit once the comanda writes a real `preparing` status.
**Action:** Remove the `Preparando` step from the timeline component. Two-step bar only.

### 2.10 Search has no clear button or empty state
**Issue:** User has to backspace; "no results" message missing.
**Fix:** X button in input; "Sin resultados para 'X'" empty state with link to clear.

### 2.11 No skeleton for menu grid
**Issue:** Cards pop in cold; on slow networks looks like the page is blank.
**Fix:** Show 4 skeleton cards while menuItems load.

### 2.12 Greeting / hero copy
**Issue:** Hardcoded fallback "Tu comedor" if no companyName. Could be branded.
**Fix:** Use "Vidana" as branded fallback or remove the hero name when companyName is empty (just show subtitle).

### 2.13 Profile is read-only
**Issue:** Can't edit name, change password, set dietary preferences.
**Fix:** Phase 2 — add edit name/password actions. Defer.

### 2.14 No minimum order amount surfacing
**Issue:** If company sets a minimum (future field), no UI to communicate it.
**Fix:** Defer until field exists.

### 2.15 Floating cart bar overlaps order detail bottom row
**Issue:** Viewing /order/orders/[id] with items in cart, FAB sits over total/notes.
**Fix:** Hide FAB on detail routes OR add bottom padding equal to FAB height when cart has items.

---

## Section 3 — Performance

### 3.1 All `menuItems` fetched at once
**Issue:** `useCollection` pulls every active item. With 50-100 items per company, mobile cold load is slow.
**Fix:** Already paged conceptually via category filter (client-side). For 100+ menus consider server-side pagination + virtual scroll. **Defer until a company hits >80 items** — current largest is well under.

### 3.2 Profile reads ALL portal orders to compute stats
**Issue:** [profile/page.tsx:78-90](src/app/order/profile/page.tsx#L78) fetches every consumption ever for the user.
**Fix:** (a) Add `limit(100)` to the query. (b) Long-term: aggregate stats in a separate `userStats/{uid}` doc updated by a Cloud Function.

### 3.3 OrdersPage same problem
**Issue:** [orders/page.tsx:177](src/app/order/orders/page.tsx#L177) fetches all consumptions for user, filters/sorts client-side.
**Fix:** `limit(50)` + "Cargar más" button. After 6 months a heavy user has 300+ orders.

### 3.4 Image optimization
**Issue:** Need to verify `next.config.ts` `images.domains` includes Firebase Storage host.
**Fix:** Audit + add `firebasestorage.googleapis.com` if missing. Use `sizes` prop on hero + cards.

### 3.5 5+ snapshot listeners per page
**Issue:** Each `useDoc`/`useCollection` keeps a Firestore listener open. On mobile with cold-cache + slow network, this competes with image loads.
**Fix:** Acceptable for now; flag as monitoring item. If LCP regresses, switch static-ish data (Company, MenuItems) to one-shot `getDoc/getDocs`.

---

## Section 4 — iOS / native feel

### 4.1 No haptic on confirm or success
**Issue:** Cards have haptic('light') and haptic('success'), but "Confirmar orden" + OrderSuccess don't fire.
**Fix:** haptic('success') on submit success; haptic('light') on bottom-tab change.

### 4.2 Sticky search bar may overlap iOS status bar
**Issue:** `top-0` without explicit `safe-area-inset-top` — works because OrderLayout handles it, but worth confirming.
**Fix:** Audit. Add `pt-[env(safe-area-inset-top)]` to OrderHeader if needed.

### 4.3 Bottom-tab `min-h-[44px]`
**Issue:** Apple HIG min, prefer 48px+ for thumb targets.
**Fix:** Bump to `min-h-[48px]`.

### 4.4 No pull-to-refresh
**Issue:** Common iOS gesture missing on /order/orders.
**Fix:** Capacitor PullToRefresh or web-native version. Defer to Phase 3.

### 4.5 No swipe-to-delete on cart
**Issue:** iOS pattern; current uses minus button.
**Fix:** Framer Motion drag-to-delete with red swipe-reveal. Worth doing.

### 4.6 No system theme follow
**Issue:** Light only. iOS dark mode users get bright UI at night.
**Fix:** Defer. Significant scope; UI assumes light bg throughout. Track as v3.

### 4.7 No deep-link support
**Issue:** Capacitor app doesn't handle `vidana://order/items/X` URLs.
**Fix:** Defer. Universal Links + capacitor.config addition is its own task.

---

## Section 5 — Accessibility (a11y)

### 5.1 Color-only state indicators
**Issue:** Open/Closed dot relies on emerald/red color. Colorblind users miss.
**Fix:** Add icon variants (Store filled vs StoreOff icon swap).

### 5.2 No focus-visible rings
**Issue:** Hover styles everywhere, no keyboard focus indicators.
**Fix:** Add `focus-visible:ring-2 focus-visible:ring-primary` to all interactive elements (buttons, cards, pills).

### 5.3 No aria-current / aria-live
**Issue:** Bottom-tab active state not announced; cart count changes silent for SR users.
**Fix:** `aria-current="page"` on active tab; `<div aria-live="polite">{totalItems}</div>` near floating cart.

### 5.4 Confetti reads as screen-reader noise
**Issue:** `<div>` dots have no aria-hidden.
**Fix:** `aria-hidden="true"` on the confetti container.

### 5.5 No semantic landmarks
**Issue:** Layout uses divs; no `<main>`, `<nav>`, `<header>`.
**Fix:** OrderLayout structural pass: wrap main content in `<main>`, bottom-tab in `<nav>`, OrderHeader in `<header>`.

### 5.6 Reduced-motion not respected
**Issue:** OrderSuccess confetti runs unconditionally. Same for sheet drag animations.
**Fix:** Wrap motion.div with `prefers-reduced-motion` check; degrade to fade.

---

## Section 6 — Out of scope (explicit)

- New checkout payment integrations (current: nomina/efectivo/tarjeta/transferencia, all deferred to in-person)
- Multi-tenant theming (each company gets brand colors) — defer
- Loyalty / points system — defer
- Translations (es-only stays)
- Tablet / kiosk layouts — separate routes (`/kiosk`, `/pos`) cover this

## Section 7 — Instrumentation (added in CEO-pass 2026-04-27)

### 7.1 GA4 funnel events on /order
**Why:** Cannot prove any of this moved behavior without baseline. Currently `NEXT_PUBLIC_GA_MEASUREMENT_ID=G-5XQXVXJ88Y` is wired but no portal-specific events fire.
**Events to track (Phase A):**
- `portal_open` — landing on /order
- `category_select` — pill tap
- `item_view` — detail sheet open
- `item_add_to_cart` — quick-add OR sheet add
- `cart_open` — /order/cart visit
- `cart_abandon` — cart had items, user left without confirming (15-min idle threshold)
- `order_confirm` — successful submit
- `order_repeat` — "Pedir de nuevo" tapped
- `restaurant_closed_blocked` — confirm attempt while closed
- `portal_disabled_seen` — admin-disabled screen rendered

Each event includes `companyId` (anonymized via hash, not raw) so we can dashboard per-client.

### 7.2 Post-order feedback prompt
**Why:** Single biggest churn signal we don't have. Two hours of work, one Firestore collection.
**Implementation:** On OrderSuccess screen, after confetti, show "¿Cómo estuvo tu orden?" 👍 👎 prompt. On tap, write `companies/{companyId}/orderFeedback/{id}` with `{ orderId, rating: 'up'|'down', uid, timestamp, reason? }`. If thumbs-down, ask one-tap reason (slow / wrong / cold / other). Defer comment field to Phase B.
**Eng-pass (2026-04-27):**
- Use the **awaiting** variant (`addDoc` + try/catch surfacing toast on failure), NOT `addDocumentNonBlocking` — the latter swallows errors and the user sees a fake success state.
- Firestore rate-limit rule: `allow create: if request.auth.uid == request.resource.data.uid && (resource == null || request.time > resource.data.timestamp + duration.value(60,'s'));` Effectively 1 feedback / 60s per uid. Reject with toast on rejection.
- Required composite index: `companies/{companyId}/orderFeedback (uid ASC, timestamp DESC)` for admin dashboard query — declare in `firestore.indexes.json` before deploy.
**Surface:** Per-company dashboard for Santiago + admin role to spot trending complaints.

### 7.3 Sentry error tracking — **DEFERRED TO PHASE B (Eng-pass 2026-04-27)**
**Why deferred:** Capacitor remote-URL setup has known source-map gotchas (the WebView's URL is `https://vidana.com.mx`, not a bundled asset, so source-map paths must match the deployed build exactly). Setting it up properly is ~half a day and the bug-fix sprint shouldn't carry that detour. Phase A ships on raw Firestore error logs + GA4 `exception` events + the new Phase A.5 awaiting-write toasts. Phase B revisits with concrete error patterns to tune.
**Phase A interim observability:**
- All §7.2 + §1.6 + §1.7 writes use awaiting variant with try/catch + toast on failure (visible to user, logged to console with `[order-portal]` prefix grep-able in Firebase logs).
- GA4 `exception` event fires on any caught error in cart submit / feedback write.
- Manual log review for first 72h post-deploy.
**Phase B implementation:**
- `@sentry/nextjs` for App Hosting (web)
- `@sentry/capacitor` for the iOS wrapper
- Source-map upload on each App Hosting deploy (CI step)
- Alert on >5 errors/min from any companyId

### 7.4 Push notifications for order-ready (Phase B)
**Why:** Highest-value retention lever; APNs key already provisioned (`VJQW4RF8SJ`, bundle `mx.com.vidana.app`).
**Phase B work:**
- Cloud Function trigger on `consumptions/{id}` status flip pending→completed
- FCM token registration on signup (`@capacitor/push-notifications` already imported per session-2026-04-16)
- Per-user `users/{uid}.fcmTokens: string[]` field
- Spanish copy: "¡Tu orden #1234 está lista para recoger!"

## Section 9 — Design-pass adds (2026-04-27)

### 9.1 Copy / voice spec (inline)
**Why:** Multiple placeholder strings in the codebase ("Tu comedor", closed-restaurant fallback TBD). Need one voice.
**Brand voice:** Warm, efficient, lightly playful. Mexican Spanish (no Spain forms). Sentence case for buttons. Title case never.
**Status copy table:**
- Open: "Abierto" (green dot + Store icon)
- Closed: "Cerrado" (red dot + StoreOff icon) + "Abre {hora}" subtext
- Closed-restaurant cart block: "El comedor abre a las {hora}. Programa tu orden." + force schedule mode.
- Portal disabled: "El portal está temporalmente fuera de servicio. Vuelve pronto."
- Empty cart: "Tu carrito está vacío" / "Agrega platillos del menú"
- Order success: "¡Listo! Orden #{n}" / "Te avisaremos cuando esté preparada."
- Order success thumbs prompt: "¿Cómo estuvo?"
- Hero fallback (no companyName): drop the heading; show only subtitle if any.
- Quick-add intercepted (required modifier): no copy needed; just open the sheet — sheet's required-group label tells the story.

### 9.2 Quick-add fly-to-cart + total-tick microinteractions
**Why:** Biggest "real app" payoff per Claude design review. Two days of Framer Motion.
**Mechanics:**
- On quick-add: animated `+1` badge flies from card position to floating cart bar (Framer Motion `layoutId` shared element).
- On cart total change: number tick animation (digits scroll up/down, ~300ms spring).
- On cart bar appearance: existing spring-in stays.
- haptic('light') on flight launch; haptic('success') on landing.
**Skip when:** prefers-reduced-motion is set — fall through to existing static add.

### 9.3 Default schedule mode logic
**Why:** "¿Cuándo lo quieres? Ahora / Programar" is a decision the user makes every order. Twice daily × every employee = wasted taps. Hide it behind a link.
**Mechanics:**
- If restaurant is open and user hasn't manually picked a slot: default `scheduleMode = 'now'` and show a small "Programar para más tarde" link instead of the toggle.
- If restaurant is closed: force `scheduleMode = 'schedule'` and show only the slot picker (no toggle).
- Once user clicks "Programar para más tarde" and picks a slot, show the inline toggle so they can switch back.
**File:** [src/app/order/cart/page.tsx](src/app/order/cart/page.tsx)

### 9.4 Cart receipt redundancy fix + image-fallback + keyboard-avoidance audit
**A. Cart receipt redundancy:** Currently the cart shows full editable items list AND a receipt-style line-by-line breakdown in the sticky bottom bar. Mobile = duplicated info. Replace with collapsed `Subtotal: $X · Total: $Y` row that taps-to-expand for breakdown. Keep "ver desglose" tap-target ≥40px.
**B. Image fallback on MenuCard:** When `imageUrl` 404s or fails to load, show category icon + brand-tinted bg instead of broken image. `<Image onError>` handler.
**C. Keyboard-avoidance audit:** Open cart on iPhone, tap a special-instructions textarea. Verify the Confirm button isn't covered by the keyboard. If yes, add `keyboard-avoidance` padding or scroll-into-view via `@capacitor/keyboard` event listener.
**Files:** [cart/page.tsx](src/app/order/cart/page.tsx), [menu-card.tsx](src/components/order/menu-card.tsx), [order-layout.tsx](src/components/order/order-layout.tsx)

## Section 8 — Rollout safety (added in CEO-pass)

### 8.1 Feature-flag the closed-restaurant gate per-company
**Why:** A TZ bug in §1.6 affects every client at once. Feature-flag = ship to one pilot first.
**Implementation (Eng-pass renamed):**
- Add `Company.orderPortalFlags: { closedGateEnabled?: boolean; portalDisabledScreen?: boolean }` to `src/lib/types.ts`. (Renamed from `orderPortalFeatureFlags` — shorter, matches existing field naming.)
- Read flag in cart submit handler. Default migration: existing companies without the field get `closedGateEnabled ?? false`, `portalDisabledScreen ?? true` (portal-disabled gate is safe to default-on; closed-restaurant gate is risky so default-off until per-company opt-in).
- Configuración → Portal de Ordenes tab gets per-company toggles.
- No data migration needed — `??` defaults handle the missing-field case.

### 8.2 Rollback plan
- Each Phase A item is independently revertable (no cross-cutting refactors).
- Mark §1.6, §1.7, §3.2, §3.3 as "watch first 24h" — review GA4 + Sentry dashboards before flipping flags on additional companies.

---

## Phasing

**Phase 0 — Gating (ship before any Phase A code) (Eng-pass add):**
- Update `firestore.rules`: feedback rate-limit (§7.2), defense-in-depth closed-restaurant check (§1.6), `orderPortalFlags` field write rules (§8.1).
- Update `firestore.indexes.json`: `(uid ASC, timestamp DESC)` on `orderFeedback`; `(userId ASC, createdAt DESC)` on `consumptions` for §3.2/§3.3 paginations.
- Deploy rules + indexes, wait for index build to complete (1-5min), verify in Firebase Console.
- Emulator smoke-test the rules locally before deploy if rules diff is non-trivial.
- This step is gating: no Phase A merge to `main` until indexes are in `READY` state, otherwise §3.2/§3.3 silently return empty (known gotcha).

**Phase A (ship in ~2 weeks, realistic for solo):**
Correctness: §1.1, §1.2, §1.3, §1.4, §1.5, §1.6, §1.7, §1.9
UX: §2.1 (hero brand fallback + photo spec), §2.2, §2.6, §2.7, §2.8, §2.10, §2.11
Perf: §3.2, §3.3
iOS: §4.1
A11y: §5.4
Instrumentation: §7.1 (GA4 events), §7.2 (post-order feedback w/ binary + reason picker, awaiting writes, rate-limited)
Rollout: §8.1 (feature flags), §8.2 (rollback plan)
Design-pass: §9.1 (copy/voice spec), §9.2 (fly-to-cart + total-tick), §9.3 (default schedule mode), §9.4 (cart receipt + image-fallback + keyboard audit)

**Phase B (next sprint):** §1.10, §1.11, §2.3, §2.4, §2.5, §2.15, §4.3, §4.5, §5.1, §5.2, §5.3, §5.5, §5.6, §7.3 (Sentry web + Capacitor), §7.4 (push notifications)
- Why: Larger UX upgrades + a11y pass + push notifications (high-leverage retention) + production error tracking with proper Capacitor source-map setup.

**Phase C (defer / track):** §1.8, §2.12, §2.13, §2.9-DROPPED, §3.1, §3.4, §3.5, §4.2, §4.4, §4.6, §4.7
- Why: Either monitoring items, lower priority, or own plan.

---

## Success criteria (rewritten in CEO-pass — behavior over hygiene)

**Behavior metrics (the real test):**
- DAU per active company ÷ eligible employees ≥ 40% within 4 weeks of ship
- Repeat-order rate (≥2 orders in 7 days for the same user) ≥ 25%
- Cart-to-confirm conversion ≥ 70% (measured via §7.1 GA4 events)
- Median time from `portal_open` → `order_confirm` ≤ 90 seconds
- Post-order feedback (§7.2): >85% thumbs-up sustained week-over-week
- < 1% of orders trigger Sentry errors

**Engineering hygiene (necessary but not sufficient):**
- Closed-restaurant gate ships behind feature flag; no client locked out by accident.
- Profile + Orders queries: `limit(50)` enforced.
- iOS haptics on confirm + success.
- Order-number collision rate = 0 over 1 week (§1.3).

---

## Open questions (resolved in review passes)

1. ~~**Hero fallback**~~ → §2.1 Phase A: branded illustration + dark overlay; gradient as second fallback (Design-pass).
2. ~~**Order number scheme**~~ → §1.3: `Date.now() % 1_000_000`, no suffix, no counter doc (Design-pass).
3. ~~**Auto-advance Preparando**~~ → §2.9 dropped entirely (CEO-pass).
4. **Favorites scope** — Phase B (§2.5). Customers pinned to one companyId so per-user is functionally per-company.
5. ~~**Closed-restaurant copy**~~ → §9.1: "El comedor abre a las {hora}. Programa tu orden." (Design-pass).

---

## Section 10 — Test plan (Eng-pass add)

**Manual smoke + TestFlight checklist** — runs end of Phase A, before merge to `main`.

### 10.1 Browser smoke (Chrome + Safari)
- [ ] Hero photo loads when `heroImageUrl` set; falls back to branded illustration when empty (§2.1)
- [ ] Open state shows "Abierto" + green dot reading from `operatingHours` (§1.1)
- [ ] Closed state: cart submit disabled, copy "El comedor abre a las {hora}" (§1.6, §9.1) — flip device clock to test if needed
- [ ] Quick-add on item with required modifier opens sheet (§2.2)
- [ ] Cart with 2× same item + different modifiers: repeat order preserves both (§1.2)
- [ ] Cart submit → success → 👍/👎 feedback → reason picker on 👎 → toast on success/failure (§7.2)
- [ ] Submit twice within 60s → second feedback rejected with toast (§7.2 rate limit)
- [ ] `Company.orderPortalEnabled = false` → polite-disabled screen (§1.7)
- [ ] Profile + Orders pages: only 50 most recent loaded (§3.2, §3.3)
- [ ] GA4 DebugView: `portal_open`, `item_add_to_cart`, `order_confirm`, `order_repeat` fire with `companyId` hash (§7.1)

### 10.2 TestFlight (iOS native)
- [ ] All browser smokes above pass on TestFlight build
- [ ] Haptic on quick-add + on order confirm + on success (§4.1, §9.2)
- [ ] Quick-add fly-to-cart animation runs (§9.2); falls through to static-add when system "Reduce Motion" enabled (§5.6)
- [ ] Cart special-instructions textarea: keyboard doesn't cover Confirm button (§9.4C)
- [ ] Closed-restaurant gate honors Mexico City TZ even when device clock is in another zone (§1.6)
- [ ] Confetti respects iOS Reduce Motion (§5.6)

### 10.3 Acceptance gates
- All Phase 0 firestore.rules + indexes deployed and `READY`
- All §1.* High-severity items pass smoke
- §7.1 GA4 events visible in DebugView
- Pilot company (one) has `orderPortalFlags.closedGateEnabled = true`; rest stay default `false`
- Rollback plan §8.2 acknowledged in commit message of merge

---

## Section 11 — Eng-pass deliverables checklist

- [x] `firestore.rules` diff: §7.2 rate-limit rule, §1.6 defense-in-depth `isOrderWithinHours`, §8.1 `orderPortalFlags` write rules (admin-only) — landed Phase 0
- [x] `firestore.indexes.json` diff: orderFeedback `(uid, timestamp)`, consumptions `(userId, createdAt)` — landed Phase 0
- [x] `src/lib/types.ts`: `Company.orderPortalFlags`, drop `(company as any)` casts — landed Phase A
- [x] `src/lib/operating-hours.ts`: pin all checks to `APP_TIMEZONE` via `formatInTimeZone` — verified; added `isOpenAt(operatingHours, when)` for slot validation in Phase B
- [x] feedback write awaits + toast on error — implemented inline in `OrderFeedbackPrompt` (uses `setDoc` to `companies/{cid}/orderFeedback/{uid}_{orderId}` matching the rate-limit rule)
- [x] Phase 0 deploy commands (rules + indexes) executed and verified before Phase A code

### Phase B (this pass)

- [x] §1.11 `useIsMobile` migrated to `useSyncExternalStore` + `matchMedia`; SSR snapshot pinned to `false`
- [x] §9.2 fly-to-cart layer (`src/components/order/fly-to-cart.tsx`) mounted in `OrderLayout`; quick-add captures origin rect; `[data-fly-to-cart-target]` on floating cart bar; reduced-motion = no-op
- [x] §9.3 default schedule mode collapses to "Programar para más tarde" link when open; force schedule + slot picker only when closed
- [x] §9.4B `MenuCard` `onError` fallback to `UtensilsCrossed` icon on brand-tinted bg
- [x] Codex bug-review pass: closed-gate bypass closed (any-mode submit blocked when `!isOpenNow && !scheduledFor`); time slots filtered to operating hours via `isOpenAt`; orders status filter treats missing/non-completed as active; `portal_disabled_seen` moved out of render-side-effect

### Still deferred

- [ ] §7.3 Sentry (web + Capacitor) + source-map upload — half-day, needs CI step
- [ ] §7.4 Push notifications (Cloud Function trigger on `consumptions` status flip + FCM tokens)
- [ ] §10.2 TestFlight smoke (haptics, fly-to-cart on iOS, keyboard-avoidance §9.4C)
- [ ] §9.4C keyboard-avoidance audit (requires device)
- [ ] §10.1 logged-in browser smoke for repeat-order, feedback rate-limit, GA4 DebugView

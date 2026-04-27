# Order Section Visual Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Redesign the order section to use a Clean Minimal theme — white/gray background, red as the only brand color, and a configurable food photo hero.

**Architecture:** Four targeted changes: swap the primary CSS variable to red (cascades to all shadcn/ui components automatically), remove the blue gradient from the layout wrapper, redesign the MenuHero component to support a photo background with embedded status/toggle content, and add the `heroImageUrl` config field to the admin Portal tab. No new components are created.

**Tech Stack:** Next.js 15, TypeScript, Tailwind CSS, shadcn/ui (Popover), Lucide icons, Firebase Firestore

---

## File Map

| Action | File | Responsibility |
|--------|------|----------------|
| Modify | `src/app/globals.css` | Swap `--primary` and `--ring` to Vidana red |
| Modify | `src/components/order/order-layout.tsx` | Remove blue gradient background |
| Modify | `src/lib/types.ts` | Add `heroImageUrl?: string` to Company |
| Modify | `src/components/order/legal-links-popover.tsx` | Add optional `triggerClassName` prop |
| Modify | `src/components/order/menu-hero.tsx` | Photo hero + embedded status badges + desktop toggle |
| Modify | `src/app/order/page.tsx` | Pass new hero props, remove standalone status bar section |
| Modify | `src/app/configuracion/components/PortalTab.tsx` | Add heroImageUrl state, sync, UI |

---

### Task 1: Swap Primary Color to Red

**Files:**
- Modify: `src/app/globals.css`

- [ ] **Step 1: Update CSS variables in light mode**

In `src/app/globals.css`, inside `:root { ... }`, replace:

```css
    --primary: 224 76% 48%;
    --primary-foreground: 0 0% 100%;
```

with:

```css
    --primary: 0 85% 57%;
    --primary-foreground: 0 0% 100%;
```

And replace:

```css
    --ring: 224 76% 48%;
```

with:

```css
    --ring: 0 85% 57%;
```

- [ ] **Step 2: Update CSS variables in dark mode**

Inside `.dark { ... }`, replace:

```css
    --primary: 224 76% 60%;
    --primary-foreground: 0 0% 100%;
```

with:

```css
    --primary: 0 85% 62%;
    --primary-foreground: 0 0% 100%;
```

And replace:

```css
    --ring: 224 76% 60%;
```

with:

```css
    --ring: 0 85% 62%;
```

- [ ] **Step 3: Verify no syntax errors**

Run: `cd "/Users/santiagomiranda/Documents/Vidana/Vidana App" && npx tsc --noEmit 2>&1 | head -10`

Expected: no new errors (existing pre-existing errors are fine).

- [ ] **Step 4: Commit**

```bash
cd "/Users/santiagomiranda/Documents/Vidana/Vidana App"
git add src/app/globals.css
git commit -m "feat(design): swap primary color from blue to Vidana red"
```

---

### Task 2: Remove Blue Gradient from Order Layout

**Files:**
- Modify: `src/components/order/order-layout.tsx`

- [ ] **Step 1: Remove the inline gradient style**

In `src/components/order/order-layout.tsx`, find this div (around line 72):

```tsx
      <div className="flex flex-col min-h-screen" style={{ background: 'linear-gradient(135deg, #1a3fa8 0%, #2563eb 50%, #1e40af 100%)' }}>
```

Replace it with:

```tsx
      <div className="flex flex-col min-h-screen bg-background">
```

- [ ] **Step 2: Verify it compiles**

Run: `cd "/Users/santiagomiranda/Documents/Vidana/Vidana App" && npx tsc --noEmit 2>&1 | grep "order-layout" | head -5`

Expected: no output (no errors).

- [ ] **Step 3: Commit**

```bash
cd "/Users/santiagomiranda/Documents/Vidana/Vidana App"
git add src/components/order/order-layout.tsx
git commit -m "feat(design): remove blue gradient background from order layout"
```

---

### Task 3: Add heroImageUrl to Company Type

**Files:**
- Modify: `src/lib/types.ts`

- [ ] **Step 1: Add the field to the Company type**

In `src/lib/types.ts`, find the `Company` type. Find the `privacyUrl?: string;` line and add `heroImageUrl` after it:

```typescript
  privacyUrl?: string;
  heroImageUrl?: string;   // URL to hero/banner photo for the order portal (1280×480px recommended)
```

- [ ] **Step 2: Verify it compiles**

Run: `cd "/Users/santiagomiranda/Documents/Vidana/Vidana App" && npx tsc --noEmit 2>&1 | grep "types.ts" | head -5`

Expected: no output.

- [ ] **Step 3: Commit**

```bash
cd "/Users/santiagomiranda/Documents/Vidana/Vidana App"
git add src/lib/types.ts
git commit -m "feat(types): add heroImageUrl field to Company"
```

---

### Task 4: Add triggerClassName Prop to LegalLinksPopover

**Files:**
- Modify: `src/components/order/legal-links-popover.tsx`

This allows the popover's trigger button to be styled differently when rendered inside the dark hero.

- [ ] **Step 1: Update the interface and button**

Replace the entire file `src/components/order/legal-links-popover.tsx` with:

```typescript
'use client';

import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { Info, FileText, Shield } from 'lucide-react';

interface LegalLinksPopoverProps {
  termsUrl?: string;
  privacyUrl?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  triggerClassName?: string;
}

export function LegalLinksPopover({ termsUrl, privacyUrl, open, onOpenChange, triggerClassName }: LegalLinksPopoverProps) {
  // Don't render if no URLs configured
  if (!termsUrl && !privacyUrl) return null;

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={triggerClassName ?? 'p-2 rounded-full hover:bg-muted/50 transition-colors text-muted-foreground hover:text-foreground'}
          aria-label="Información legal"
        >
          <Info size={18} />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-56 p-2" align="end">
        <div className="space-y-1">
          {termsUrl && (
            <a
              href={termsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-muted transition-colors"
            >
              <FileText size={15} className="text-muted-foreground" />
              Términos y Condiciones
            </a>
          )}
          {privacyUrl && (
            <a
              href={privacyUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-muted transition-colors"
            >
              <Shield size={15} className="text-muted-foreground" />
              Política de Privacidad
            </a>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
```

- [ ] **Step 2: Verify it compiles**

Run: `cd "/Users/santiagomiranda/Documents/Vidana/Vidana App" && npx tsc --noEmit 2>&1 | grep "legal-links" | head -5`

Expected: no output.

- [ ] **Step 3: Commit**

```bash
cd "/Users/santiagomiranda/Documents/Vidana/Vidana App"
git add src/components/order/legal-links-popover.tsx
git commit -m "feat: add triggerClassName prop to LegalLinksPopover"
```

---

### Task 5: Redesign MenuHero with Photo Background

**Files:**
- Modify: `src/components/order/menu-hero.tsx`

The hero now supports a food photo background, shows open/closed + prep time badges bottom-left, icon buttons top-right, and the order type toggle bottom-right on desktop only.

- [ ] **Step 1: Replace the entire file**

Replace the entire contents of `src/components/order/menu-hero.tsx` with:

```typescript
'use client';

import { useState } from 'react';
import { CalendarDays, Clock, Store, UtensilsCrossed, ShoppingBag } from 'lucide-react';
import { isRestaurantOpen } from '@/lib/operating-hours';
import { LegalLinksPopover } from '@/components/order/legal-links-popover';
import type { MenuSchedule, OperatingHour } from '@/lib/types';

interface MenuHeroProps {
  schedules: MenuSchedule[];
  companyName: string;
  heroImageUrl?: string;
  operatingHours?: OperatingHour[];
  estimatedPrepTime?: string;
  onOpenHoursModal?: () => void;
  termsUrl?: string;
  privacyUrl?: string;
  takeAwayEnabled?: boolean;
  orderType?: 'eat_in' | 'take_away';
  onOrderTypeChange?: (type: 'eat_in' | 'take_away') => void;
}

export function MenuHero({
  companyName,
  heroImageUrl,
  operatingHours,
  estimatedPrepTime,
  onOpenHoursModal,
  termsUrl,
  privacyUrl,
  takeAwayEnabled,
  orderType,
  onOrderTypeChange,
}: MenuHeroProps) {
  const [legalPopoverOpen, setLegalPopoverOpen] = useState(false);

  const hasHours = operatingHours && operatingHours.length > 0;
  const isOpen = hasHours ? isRestaurantOpen(operatingHours) : null;
  const hasLegal = !!(termsUrl || privacyUrl);

  const bgStyle: React.CSSProperties = heroImageUrl
    ? { backgroundImage: `url(${heroImageUrl})`, backgroundSize: 'cover', backgroundPosition: 'center' }
    : { background: 'linear-gradient(135deg, #c8a882 0%, #a07850 50%, #8a6040 100%)' };

  return (
    <div
      className="relative overflow-hidden rounded-t-2xl rounded-b-xl h-44 md:h-52"
      style={bgStyle}
    >
      {/* Dark gradient overlay for text legibility */}
      <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/20 to-transparent" />

      {/* Top-right icon buttons */}
      {(hasHours || hasLegal) && (
        <div className="absolute top-3 right-3 z-10 flex items-center gap-2">
          {hasHours && onOpenHoursModal && (
            <button
              type="button"
              onClick={onOpenHoursModal}
              className="p-2 rounded-full bg-black/30 backdrop-blur-sm text-white hover:bg-black/50 transition-colors"
              aria-label="Horario del restaurante"
            >
              <CalendarDays size={16} />
            </button>
          )}
          {hasLegal && (
            <LegalLinksPopover
              termsUrl={termsUrl}
              privacyUrl={privacyUrl}
              open={legalPopoverOpen}
              onOpenChange={setLegalPopoverOpen}
              triggerClassName="p-2 rounded-full bg-black/30 backdrop-blur-sm text-white hover:bg-black/50 transition-colors"
            />
          )}
        </div>
      )}

      {/* Bottom row: company name/badges left, desktop toggle right */}
      <div className="absolute bottom-0 left-0 right-0 z-10 p-5 md:p-6 flex items-end justify-between gap-4">
        {/* Left: name + status */}
        <div className="flex flex-col gap-2 min-w-0">
          <h1 className="text-2xl md:text-3xl font-bold text-white truncate">
            {companyName || 'Tu comedor'}
          </h1>
          <div className="flex items-center gap-3 flex-wrap">
            {isOpen !== null && (
              <div className="flex items-center gap-1.5">
                <Store size={12} className={isOpen ? 'text-green-400' : 'text-red-400'} />
                <span className={`text-xs font-semibold ${isOpen ? 'text-green-400' : 'text-red-400'}`}>
                  {isOpen ? 'Abierto' : 'Cerrado'}
                </span>
              </div>
            )}
            {estimatedPrepTime && (
              <div className="flex items-center gap-1.5 text-white/80">
                <Clock size={12} />
                <span className="text-xs">{estimatedPrepTime}</span>
              </div>
            )}
          </div>
        </div>

        {/* Right: desktop-only order type toggle */}
        {takeAwayEnabled && orderType && onOrderTypeChange && (
          <div className="hidden md:flex shrink-0 rounded-full bg-white/15 backdrop-blur-sm p-1 gap-1">
            <button
              type="button"
              onClick={() => onOrderTypeChange('eat_in')}
              className={`flex items-center gap-2 px-4 py-2 rounded-full text-sm font-medium transition-all ${
                orderType === 'eat_in'
                  ? 'bg-white text-foreground shadow-sm'
                  : 'text-white/80 hover:text-white'
              }`}
            >
              <UtensilsCrossed size={14} />
              Comer aquí
            </button>
            <button
              type="button"
              onClick={() => onOrderTypeChange('take_away')}
              className={`flex items-center gap-2 px-4 py-2 rounded-full text-sm font-medium transition-all ${
                orderType === 'take_away'
                  ? 'bg-white text-foreground shadow-sm'
                  : 'text-white/80 hover:text-white'
              }`}
            >
              <ShoppingBag size={14} />
              Para llevar
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Verify it compiles**

Run: `cd "/Users/santiagomiranda/Documents/Vidana/Vidana App" && npx tsc --noEmit 2>&1 | grep "menu-hero" | head -5`

Expected: no output.

- [ ] **Step 3: Commit**

```bash
cd "/Users/santiagomiranda/Documents/Vidana/Vidana App"
git add src/components/order/menu-hero.tsx
git commit -m "feat(design): redesign MenuHero with photo background and embedded status content"
```

---

### Task 6: Update Order Page to Wire New Hero Props

**Files:**
- Modify: `src/app/order/page.tsx`

Three changes: (1) pass new props to `<MenuHero>`, (2) remove the standalone `OrderStatusBar` + `LegalLinksPopover` status bar section below the hero, (3) add `md:flex` / `md:hidden` so the mobile order type toggle is hidden on desktop (which now shows it in the hero).

- [ ] **Step 1: Read the current imports at the top of the file**

Read lines 1-20 of `src/app/order/page.tsx` to see the current imports. You will see imports for `OrderStatusBar` and `LegalLinksPopover`.

- [ ] **Step 2: Remove OrderStatusBar and LegalLinksPopover imports**

Find and remove these two import lines:

```typescript
import { OrderStatusBar } from '@/components/order/order-status-bar';
import { LegalLinksPopover } from '@/components/order/legal-links-popover';
```

- [ ] **Step 3: Remove legalPopoverOpen state**

Find and remove this state declaration:

```typescript
  const [legalPopoverOpen, setLegalPopoverOpen] = useState(false);
```

- [ ] **Step 4: Update the MenuHero JSX call**

Find the current `<MenuHero` usage (currently around line 213):

```tsx
      <MenuHero
        schedules={activeSchedules}
        companyName={(company as any)?.portalDisplayName ?? company?.name ?? ''}
      />
```

Replace it with:

```tsx
      <MenuHero
        schedules={activeSchedules}
        companyName={(company as any)?.portalDisplayName ?? company?.name ?? ''}
        heroImageUrl={(company as any)?.heroImageUrl}
        operatingHours={(company as any)?.operatingHours}
        estimatedPrepTime={(company as any)?.estimatedPrepTime}
        onOpenHoursModal={() => setHoursModalOpen(true)}
        termsUrl={(company as any)?.termsUrl}
        privacyUrl={(company as any)?.privacyUrl}
        takeAwayEnabled={(company as any)?.takeAwayEnabled}
        orderType={orderType}
        onOrderTypeChange={setOrderType}
      />
```

- [ ] **Step 5: Remove the standalone status bar section**

Find and remove this entire block (the section between MenuHero and the order type toggle):

```tsx
      {/* Status bar: open/closed badge, prep time, hours button */}
      <div className="px-4 md:px-6 lg:px-8 pt-2">
        <div className="flex items-center gap-3 flex-wrap">
          <OrderStatusBar
            operatingHours={(company as any)?.operatingHours}
            estimatedPrepTime={(company as any)?.estimatedPrepTime}
            onOpenHoursModal={() => setHoursModalOpen(true)}
          />
          <LegalLinksPopover
            termsUrl={(company as any)?.termsUrl}
            privacyUrl={(company as any)?.privacyUrl}
            open={legalPopoverOpen}
            onOpenChange={setLegalPopoverOpen}
          />
        </div>
      </div>
```

- [ ] **Step 6: Hide mobile order type toggle on desktop**

Find the existing mobile order type toggle block:

```tsx
      {(company as any)?.takeAwayEnabled && (
        <div className="px-4 md:px-6 lg:px-8 pt-1">
```

Replace the outer div to hide it on `md:` and above (since desktop now shows it in the hero):

```tsx
      {(company as any)?.takeAwayEnabled && (
        <div className="md:hidden px-4 pt-1">
```

- [ ] **Step 7: Verify it compiles**

Run: `cd "/Users/santiagomiranda/Documents/Vidana/Vidana App" && npx tsc --noEmit 2>&1 | head -20`

Fix any errors. Common issue: if `legalPopoverOpen` is referenced anywhere else in the file, remove those references too.

- [ ] **Step 8: Commit**

```bash
cd "/Users/santiagomiranda/Documents/Vidana/Vidana App"
git add src/app/order/page.tsx
git commit -m "feat(design): wire new hero props and remove standalone status bar from order page"
```

---

### Task 7: Add heroImageUrl to PortalTab Admin Config

**Files:**
- Modify: `src/app/configuracion/components/PortalTab.tsx`

- [ ] **Step 1: Add heroImageUrl state**

After the `privacyUrl` state declaration, add:

```typescript
    const [heroImageUrl, setHeroImageUrl] = useState('');
```

- [ ] **Step 2: Sync heroImageUrl from companyDoc**

In the `if (companyDoc && companyDoc.id !== lastSyncedId)` sync block, after the `setPrivacyUrl(...)` line, add:

```typescript
        setHeroImageUrl(companyDoc.heroImageUrl ?? '');
```

In the reset block (`if (!selectedCompanyId && lastSyncedId)`), after `setPrivacyUrl('')`, add:

```typescript
        setHeroImageUrl('');
```

- [ ] **Step 3: Include heroImageUrl in handleSave**

In the `updateDoc(companyRef, { ... })` call inside `handleSave`, after `privacyUrl: privacyUrl || null,`, add:

```typescript
                heroImageUrl: heroImageUrl || null,
```

Update the `useCallback` dependency array for `handleSave` to include `heroImageUrl`:

```typescript
    }, [firestore, selectedCompanyId, orderPortalEnabled, allowedCustomerDomains, paymentMethods, takeAwayEnabled, operatingHours, estimatedPrepTime, termsUrl, privacyUrl, heroImageUrl, toast]);
```

- [ ] **Step 4: Add heroImageUrl UI field**

After the `privacyUrl` input div (before the Save button `<div className="pt-2">`), add:

```tsx
                        {/* Hero image URL */}
                        <div className="space-y-2">
                            <Label htmlFor="heroImageUrl">Imagen del restaurante (URL)</Label>
                            <Input
                                id="heroImageUrl"
                                type="url"
                                placeholder="https://..."
                                value={heroImageUrl}
                                onChange={e => setHeroImageUrl(e.target.value)}
                                className="max-w-md"
                            />
                            <p className="text-xs text-muted-foreground">
                                Aparece como fondo en la sección de pedidos. Recomendado: 1280×480px.
                            </p>
                        </div>
```

- [ ] **Step 5: Verify it compiles**

Run: `cd "/Users/santiagomiranda/Documents/Vidana/Vidana App" && npx tsc --noEmit 2>&1 | head -20`

Expected: no new errors.

- [ ] **Step 6: Commit**

```bash
cd "/Users/santiagomiranda/Documents/Vidana/Vidana App"
git add src/app/configuracion/components/PortalTab.tsx
git commit -m "feat(config): add hero image URL field to PortalTab"
```

---

## Self-Review

**Spec coverage:**
- ✅ `--primary` changed from blue to red in light + dark — Task 1
- ✅ `--ring` changed to match — Task 1
- ✅ Blue gradient removed from `order-layout.tsx` — Task 2
- ✅ `heroImageUrl` added to Company type — Task 3
- ✅ `menu-hero.tsx` updated with photo hero + gradient fallback + status badges + desktop toggle — Task 5
- ✅ `LegalLinksPopover` updated to support hero styling — Task 4
- ✅ `page.tsx` updated to pass new props and remove standalone status bar — Task 6
- ✅ `PortalTab.tsx` updated with heroImageUrl field — Task 7
- ✅ Mobile order type toggle hidden on desktop (`md:hidden`) — Task 6, Step 6

**Placeholder scan:** None found.

**Type consistency:**
- `heroImageUrl` added to `Company` in Task 3, used as `company.heroImageUrl` in Task 6 via `(company as any)?.heroImageUrl`, and stored in `PortalTab` as `heroImageUrl` string in Task 7. ✅
- `orderType` and `setOrderType` are pre-existing in `page.tsx` — passed directly to `MenuHero` in Task 6. ✅
- `OperatingHour` type used in `MenuHeroProps` (Task 5) is already defined in `types.ts`. ✅

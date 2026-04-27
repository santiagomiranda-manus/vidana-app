'use client';

import { useState, useMemo, useRef, useEffect } from 'react';
import Image from 'next/image';
import { doc, collection, query, where, orderBy, limit } from 'firebase/firestore';
import { useUser, useFirebase, useMemoFirebase, useDoc, useCollection } from '@/firebase';
import { useUserProfile } from '@/context/user-profile-context';
import type { Company, MenuItem, MenuSchedule, Consumption } from '@/lib/types';

import { MenuHero } from '@/components/order/menu-hero';
import { CategoryPills } from '@/components/order/category-pills';
import { MenuCard } from '@/components/order/menu-card';
import { ItemDetailSheet } from '@/components/order/item-detail-sheet';
import { FloatingCartBar } from '@/components/order/floating-cart-bar';
import { HoursModal } from '@/components/order/hours-modal';
import { useCart } from '@/context/cart-context';
import { Search, X, UtensilsCrossed, ShoppingBag } from 'lucide-react';
import { getNextOpenTime } from '@/lib/operating-hours';
import { trackOrderEvent } from '@/lib/order-analytics';

// ─── Helpers ────────────────────────────────────────────────────────────────────

function isScheduleActiveNow(schedule: MenuSchedule): boolean {
  const now = new Date();
  const currentDay = now.getDay(); // 0=Sun … 6=Sat

  // Check day of week
  if (schedule.daysOfWeek && schedule.daysOfWeek.length > 0) {
    if (!schedule.daysOfWeek.includes(currentDay)) return false;
  }

  // Check time restriction
  if (schedule.timeRestriction) {
    const { startTime, endTime } = schedule.timeRestriction;
    const nowMins = now.getHours() * 60 + now.getMinutes();
    const [startH, startM] = startTime.split(':').map(Number);
    const [endH, endM] = endTime.split(':').map(Number);
    const startMins = startH * 60 + startM;
    const endMins = endH * 60 + endM;
    if (nowMins < startMins || nowMins > endMins) return false;
  }

  return true;
}

// ─── Skeleton ───────────────────────────────────────────────────────────────────

function SkeletonCardGrid() {
  return (
    <div className="px-4 md:px-6 lg:px-8 space-y-4">
      {/* Hero skeleton */}
      <div className="skeleton-shimmer h-32 md:h-40 rounded-2xl" />
      {/* Search skeleton */}
      <div className="skeleton-shimmer h-11 rounded-xl" />
      {/* Pills skeleton */}
      <div className="flex gap-2">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="skeleton-shimmer h-9 w-20 rounded-full shrink-0" />
        ))}
      </div>
      {/* Cards skeleton */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 md:gap-4">
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="rounded-2xl overflow-hidden bg-white shadow-sm">
            <div className="skeleton-shimmer aspect-[4/3] w-full" />
            <div className="p-3 space-y-2">
              <div className="skeleton-shimmer h-4 w-3/4 rounded" />
              <div className="skeleton-shimmer h-3 w-full rounded" />
              <div className="skeleton-shimmer h-4 w-16 rounded" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ─── Page ───────────────────────────────────────────────────────────────────────

export default function OrderPage() {
  const { user } = useUser();
  const { firestore } = useFirebase();
  const { orderType, setOrderType } = useCart();

  // 1. Get user profile from shared context
  const { userProfile, isLoading: profileLoading } = useUserProfile();

  const companyId = userProfile?.companyId;

  // 2. Fetch company
  const companyDocRef = useMemoFirebase(
    () => (firestore && companyId ? doc(firestore, `companies/${companyId}`) : null),
    [firestore, companyId]
  );
  const { data: company } = useDoc<Company>(companyDocRef);

  // 3. Fetch active menu schedules
  const schedulesQuery = useMemoFirebase(
    () =>
      firestore && companyId
        ? query(
            collection(firestore, `companies/${companyId}/menuSchedules`),
            where('active', '==', true)
          )
        : null,
    [firestore, companyId]
  );
  const { data: schedules, isLoading: schedulesLoading } = useCollection<MenuSchedule>(schedulesQuery);

  // 4. Filter schedules active right now
  const activeSchedules = useMemo(
    () => (schedules ?? []).filter(isScheduleActiveNow),
    [schedules]
  );

  // 5. Collect all menuItemIds from active schedules
  const allItemIds = useMemo(() => {
    const ids = new Set<string>();
    for (const schedule of activeSchedules) {
      for (const id of schedule.menuItemIds) ids.add(id);
    }
    return Array.from(ids);
  }, [activeSchedules]);

  // 6. Fetch menu items — query all items for the company, then filter client-side
  //    (Firestore "in" queries max 30 items; fetching all company items is simpler)
  const menuItemsQuery = useMemoFirebase(
    () =>
      firestore && companyId
        ? query(collection(firestore, `companies/${companyId}/menuItems`))
        : null,
    [firestore, companyId]
  );
  const { data: allMenuItems, isLoading: itemsLoading } = useCollection<MenuItem>(menuItemsQuery);

  // 6b. Fetch recent portal consumptions for reorder + popular
  const recentOrdersQuery = useMemoFirebase(
    () => firestore && companyId && user
      ? query(
          collection(firestore, `companies/${companyId}/consumptions`),
          where('employeeId', '==', user.uid),
          where('source', '==', 'portal'),
          orderBy('timestamp', 'desc'),
          limit(5)
        )
      : null,
    [firestore, companyId, user]
  );
  const { data: recentOrders } = useCollection<Consumption>(recentOrdersQuery);

  // 7. Filter to only items in active schedules
  const menuItems = useMemo(() => {
    if (!allMenuItems) return [];
    if (allItemIds.length === 0 && activeSchedules.length === 0) {
      // No active schedules at all — show all items as fallback
      return allMenuItems;
    }
    if (allItemIds.length === 0) return [];
    const idSet = new Set(allItemIds);
    return allMenuItems.filter((item) => idSet.has(item.id));
  }, [allMenuItems, allItemIds, activeSchedules.length]);

  // 8. Extract categories
  const categories = useMemo(() => {
    const cats = new Set<string>();
    for (const item of menuItems) {
      if (item.category) cats.add(item.category);
    }
    return Array.from(cats).sort();
  }, [menuItems]);

  // 9. Compute category counts
  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = { Todos: menuItems.length };
    for (const item of menuItems) {
      const cat = item.category || 'Otros';
      counts[cat] = (counts[cat] || 0) + 1;
    }
    return counts;
  }, [menuItems]);

  // Recent items for "Pedir de nuevo"
  const recentItems = useMemo(() => {
    if (!recentOrders || !allMenuItems) return [];
    const seen = new Set<string>();
    const items: MenuItem[] = [];
    for (const order of recentOrders) {
      for (const oi of order.items ?? []) {
        if (!seen.has(oi.itemId) && items.length < 3) {
          seen.add(oi.itemId);
          const menuItem = allMenuItems.find(m => m.id === oi.itemId);
          if (menuItem) items.push(menuItem);
        }
      }
    }
    return items;
  }, [recentOrders, allMenuItems]);

  // Popular items based on order frequency
  const popularItemIds = useMemo(() => {
    if (!recentOrders) return new Set<string>();
    const counts = new Map<string, number>();
    for (const order of recentOrders) {
      for (const oi of order.items ?? []) {
        counts.set(oi.itemId, (counts.get(oi.itemId) ?? 0) + oi.quantity);
      }
    }
    const sorted = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]).slice(0, 3);
    return new Set(sorted.map(([id]) => id));
  }, [recentOrders]);

  // State
  const [activeCategory, setActiveCategory] = useState('Todos');
  const [selectedItem, setSelectedItem] = useState<MenuItem | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [hoursModalOpen, setHoursModalOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // §7.1 portal_open — fire once per portal mount
  useEffect(() => {
    trackOrderEvent('portal_open');
  }, []);

  // §7.1 category_select
  useEffect(() => {
    if (activeCategory && activeCategory !== 'Todos') {
      trackOrderEvent('category_select', { category: activeCategory });
    }
  }, [activeCategory]);

  const isSearching = searchQuery.trim().length > 0;

  // Filter items by search or category
  const visibleItems = useMemo(() => {
    if (isSearching) {
      const q = searchQuery.trim().toLowerCase();
      return menuItems.filter((i) => i.name.toLowerCase().includes(q));
    }
    return activeCategory === 'Todos'
      ? menuItems
      : menuItems.filter((i) => i.category === activeCategory);
  }, [menuItems, activeCategory, searchQuery, isSearching]);

  // Group items by category for section headers
  const groupedItems = useMemo(() => {
    if (isSearching || activeCategory !== 'Todos') return null;
    const groups: { category: string; items: MenuItem[] }[] = [];
    const catMap = new Map<string, MenuItem[]>();
    for (const item of visibleItems) {
      const cat = item.category || 'Otros';
      if (!catMap.has(cat)) catMap.set(cat, []);
      catMap.get(cat)!.push(item);
    }
    const sortedCats = Array.from(catMap.keys()).sort();
    for (const cat of sortedCats) {
      groups.push({ category: cat, items: catMap.get(cat)! });
    }
    return groups;
  }, [visibleItems, isSearching, activeCategory]);

  const nextOpen = getNextOpenTime(company?.operatingHours);

  // §1.7 Portal-disabled gate (compute before early returns so the effect can key on it)
  const portalFlags = company?.orderPortalFlags ?? {};
  const portalDisabledScreen = portalFlags.portalDisabledScreen ?? true;
  const isPortalDisabled =
    !!company && company.orderPortalEnabled === false && portalDisabledScreen;

  // Fire portal_disabled_seen exactly once when the disabled screen appears.
  useEffect(() => {
    if (isPortalDisabled) trackOrderEvent('portal_disabled_seen');
  }, [isPortalDisabled]);

  const isLoading = profileLoading || schedulesLoading || itemsLoading;

  if (isLoading) {
    return <SkeletonCardGrid />;
  }

  if (isPortalDisabled) {
    return (
      <div className="flex flex-col items-center justify-center py-24 text-center px-6">
        <div className="h-16 w-16 rounded-full bg-muted/50 flex items-center justify-center mb-4">
          <UtensilsCrossed className="h-8 w-8 text-muted-foreground" />
        </div>
        <p className="text-lg font-semibold">El portal no est{'\u00E1'} disponible</p>
        <p className="text-sm text-muted-foreground mt-1.5 max-w-xs">
          Vuelve m{'\u00E1'}s tarde. Si crees que es un error, contacta a tu administrador.
        </p>
      </div>
    );
  }

  const handleTapItem = (item: MenuItem) => {
    trackOrderEvent('item_view', { item_id: item.id, item_name: item.name, category: item.category });
    setSelectedItem(item);
    setSheetOpen(true);
  };

  return (
    <div className="space-y-3 pb-4">
      <MenuHero
        companyName={company?.portalDisplayName ?? company?.name ?? ''}
        heroImageUrl={company?.heroImageUrl}
        operatingHours={company?.operatingHours}
        estimatedPrepTime={company?.estimatedPrepTime}
        onOpenHoursModal={() => setHoursModalOpen(true)}
        termsUrl={company?.termsUrl}
        privacyUrl={company?.privacyUrl}
        takeAwayEnabled={company?.takeAwayEnabled}
        orderType={orderType}
        onOrderTypeChange={setOrderType}
      />

      {/* Order type toggle — only shown on mobile when take away is enabled */}
      {company?.takeAwayEnabled && (
        <div className="md:hidden px-4 pt-1">
          <div className="inline-flex rounded-full border border-border/40 bg-muted/30 p-1 gap-1">
            <button
              onClick={() => setOrderType('eat_in')}
              className={`flex items-center gap-2 px-4 py-2 rounded-full text-sm font-medium transition-all ${
                orderType === 'eat_in'
                  ? 'bg-white text-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <UtensilsCrossed size={15} />
              Comer aquí
            </button>
            <button
              onClick={() => setOrderType('take_away')}
              className={`flex items-center gap-2 px-4 py-2 rounded-full text-sm font-medium transition-all ${
                orderType === 'take_away'
                  ? 'bg-white text-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <ShoppingBag size={15} />
              Para llevar
            </button>
          </div>
        </div>
      )}

      {/* Personalized greeting */}
      {userProfile?.name && (
        <div className="px-4 pt-3">
          <p className="text-lg font-bold">Hola, {userProfile.name.split(' ')[0]}</p>
          <p className="text-sm text-muted-foreground">
            {(() => {
              const hour = new Date().getHours();
              if (hour < 12) return 'Buenos días, ¿qué se te antoja?';
              if (hour < 18) return 'Buenas tardes, ¿qué se te antoja?';
              return 'Buenas noches, ¿qué se te antoja?';
            })()}
          </p>
        </div>
      )}

      {/* Pedir de nuevo — quick reorder */}
      {recentItems.length > 0 && (
        <div className="px-4">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2">Pedir de nuevo</p>
          <div className="flex gap-3 overflow-x-auto pb-2 -mx-1 px-1">
            {recentItems.map(item => (
              <button
                key={item.id}
                type="button"
                onClick={() => handleTapItem(item)}
                className="flex items-center gap-2.5 bg-muted/30 rounded-full pl-1 pr-4 py-1 shrink-0 hover:bg-muted/50 active:scale-95 transition-all"
              >
                <div className="h-9 w-9 rounded-full overflow-hidden bg-muted shrink-0">
                  {item.imageUrl ? (
                    <Image src={item.imageUrl} alt={item.name} width={36} height={36} className="h-full w-full object-cover" />
                  ) : (
                    <div className="h-full w-full flex items-center justify-center">
                      <UtensilsCrossed size={14} className="text-muted-foreground/40" />
                    </div>
                  )}
                </div>
                <span className="text-sm font-medium whitespace-nowrap">{item.name}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="px-4 md:px-6 lg:px-8 space-y-3">
      {menuItems.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 text-center">
          <p className="text-muted-foreground text-sm">
            No hay platillos disponibles en este momento.
          </p>
          <p className="text-muted-foreground/60 text-xs mt-1">
            Vuelve a intentar mas tarde.
          </p>
          {nextOpen && <p className="text-xs text-muted-foreground mt-1">Pr{'\u00F3'}xima apertura: {nextOpen}</p>}
        </div>
      ) : (
        <>
          {/* Sticky search bar */}
          <div className="sticky top-0 z-20 bg-background/80 backdrop-blur-sm pb-1 pt-1">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar en el menú..."
                aria-label="Buscar en el menú"
                className="w-full rounded-xl bg-muted/50 px-4 py-2.5 pl-10 text-sm outline-none focus:ring-2 focus:ring-primary/20 focus:bg-white transition-all"
              />
              {isSearching && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    searchInputRef.current?.focus();
                  }}
                  aria-label="Limpiar búsqueda"
                  className="absolute right-3 top-1/2 -translate-y-1/2 h-5 w-5 flex items-center justify-center rounded-full bg-muted hover:bg-muted/80 transition-colors"
                >
                  <X className="h-3 w-3 text-muted-foreground" />
                </button>
              )}
            </div>
            {isSearching && (
              <p className="text-xs text-muted-foreground mt-1 pl-1">
                {visibleItems.length} resultado{visibleItems.length !== 1 ? 's' : ''}
              </p>
            )}
          </div>

          {!isSearching && (
            <CategoryPills
              categories={categories}
              active={activeCategory}
              onSelect={setActiveCategory}
              counts={categoryCounts}
            />
          )}

          {/* Grouped view with category headers */}
          {groupedItems ? (
            <div>
              {groupedItems.map((group) => (
                <div key={group.category}>
                  <h2 className="text-lg font-bold mt-6 mb-3">{group.category}</h2>
                  <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 md:gap-4">
                    {group.items.map((item) => (
                      <MenuCard
                        key={item.id}
                        menuItem={item}
                        onTap={() => handleTapItem(item)}
                        popular={popularItemIds.has(item.id)}
                      />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 md:gap-4">
              {visibleItems.map((item) => (
                <MenuCard
                  key={item.id}
                  menuItem={item}
                  onTap={() => handleTapItem(item)}
                  popular={popularItemIds.has(item.id)}
                />
              ))}
            </div>
          )}

          {visibleItems.length === 0 && (
            <div className="flex items-center justify-center py-12">
              <p className="text-muted-foreground text-sm">
                {isSearching
                  ? 'No se encontraron resultados.'
                  : 'No hay platillos en esta categoria.'}
              </p>
            </div>
          )}
        </>
      )}

      <ItemDetailSheet
        menuItem={selectedItem}
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
      />

      <FloatingCartBar />
      </div>

      <HoursModal
        open={hoursModalOpen}
        onOpenChange={setHoursModalOpen}
        operatingHours={company?.operatingHours}
        address={company?.address}
      />
    </div>
  );
}

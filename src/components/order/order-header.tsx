'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { UtensilsCrossed, ClipboardList, User, Clock, Circle } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useCart } from '@/context/cart-context';
import { isRestaurantOpen } from '@/lib/operating-hours';
import type { OperatingHour } from '@/lib/types';

interface OrderHeaderProps {
  companyName: string;
  operatingHours?: OperatingHour[];
  estimatedPrepTime?: string;
}

const navLinks = [
  { href: '/order', label: 'Menu', icon: UtensilsCrossed },
  { href: '/order/orders', label: 'Mis Ordenes', icon: ClipboardList },
  { href: '/order/profile', label: 'Perfil', icon: User },
] as const;

const orderTypeLabels: Record<string, string> = {
  eat_in: 'Comer aquí',
  take_away: 'Para llevar',
};

function StatusIndicators({
  orderType,
  operatingHours,
  estimatedPrepTime,
}: {
  orderType?: string;
  operatingHours?: OperatingHour[];
  estimatedPrepTime?: string;
}) {
  const hasHours = operatingHours && operatingHours.length > 0;
  const isOpen = hasHours ? isRestaurantOpen(operatingHours) : null;

  return (
    <div className="flex items-center gap-2.5 text-[11px] text-muted-foreground">
      {/* Open/Closed — only if hours configured */}
      {isOpen !== null && (
        <span className="flex items-center gap-1">
          <Circle
            size={6}
            className={isOpen ? 'fill-emerald-500 text-emerald-500' : 'fill-red-500 text-red-500'}
          />
          {isOpen ? 'Abierto' : 'Cerrado'}
        </span>
      )}
      {/* Estimated time — only if configured */}
      {estimatedPrepTime && (
        <span className="flex items-center gap-1">
          <Clock size={11} />
          {estimatedPrepTime}
        </span>
      )}
      {/* Order type */}
      {orderType && orderTypeLabels[orderType] && (
        <span className="flex items-center gap-1">
          {orderTypeLabels[orderType]}
        </span>
      )}
    </div>
  );
}

export function OrderHeader({ companyName, operatingHours, estimatedPrepTime }: OrderHeaderProps) {
  const pathname = usePathname();
  const { orderType } = useCart();

  const isActive = (href: string) => {
    if (href === '/order') return pathname === '/order';
    return pathname.startsWith(href);
  };

  return (
    <header className="sticky top-0 z-50 bg-white border-b border-border/20">
      {/* Mobile header */}
      <div className="flex md:hidden flex-col items-center justify-center py-2.5 px-4">
        <span className="text-base font-semibold text-foreground truncate">
          {companyName}
        </span>
        <StatusIndicators
          orderType={orderType}
          operatingHours={operatingHours}
          estimatedPrepTime={estimatedPrepTime}
        />
      </div>

      {/* Desktop header */}
      <div className="hidden md:flex items-center justify-between h-14 px-6 max-w-5xl mx-auto">
        <div className="flex items-center gap-4">
          <span className="text-base font-semibold text-foreground">
            {companyName}
          </span>
          <StatusIndicators
          orderType={orderType}
          operatingHours={operatingHours}
          estimatedPrepTime={estimatedPrepTime}
        />
        </div>

        <nav className="flex items-center gap-1">
          {navLinks.map(({ href, label, icon: Icon }) => {
            const active = isActive(href);
            return (
              <Link
                key={href}
                href={href}
                className={cn(
                  'flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium transition-colors',
                  active
                    ? 'text-primary bg-primary/5'
                    : 'text-muted-foreground hover:text-foreground hover:bg-muted/60'
                )}
              >
                <Icon size={16} />
                {label}
              </Link>
            );
          })}
        </nav>
      </div>
    </header>
  );
}

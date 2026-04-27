'use client';

import { useState } from 'react';
import Image from 'next/image';
import { UtensilsCrossed, Plus } from 'lucide-react';
import type { MenuItem } from '@/lib/types';
import { useCart } from '@/context/cart-context';
import { useToast } from '@/hooks/use-toast';
import { haptic } from '@/lib/haptics';
import { trackOrderEvent } from '@/lib/order-analytics';
import { flyToCartFromRect } from './fly-to-cart';

interface MenuCardProps {
  menuItem: MenuItem;
  onTap: () => void;
  popular?: boolean;
}

export function MenuCard({ menuItem, onTap, popular }: MenuCardProps) {
  const isUnavailable = menuItem.available === false;
  const hasModifiers = menuItem.modifiers && menuItem.modifiers.length > 0;
  const cart = useCart();
  const { toast } = useToast();
  // §9.4B Track image-load failure to fall back to icon + brand-tinted bg.
  const [imageBroken, setImageBroken] = useState(false);

  const handleQuickAdd = (e: React.MouseEvent) => {
    e.stopPropagation();
    // §9.2 fly-to-cart: launch animation from button rect (no-op when reduced-motion).
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    flyToCartFromRect(rect);
    haptic('success');
    cart.addItem({
      menuItem,
      quantity: 1,
      selectedModifiers: [],
      specialInstructions: '',
    });
    trackOrderEvent('item_add_to_cart', {
      item_id: menuItem.id,
      item_name: menuItem.name,
      quantity: 1,
      via: 'quick_add',
    });
    toast({ title: 'Agregado al carrito', description: menuItem.name });
  };

  return (
    <div
      onClick={isUnavailable ? undefined : () => { haptic('light'); onTap(); }}
      className={`group relative flex flex-col bg-white rounded-2xl shadow-sm overflow-hidden text-left transition-all duration-200 hover:shadow-md active:scale-[0.97] ${isUnavailable ? 'cursor-not-allowed' : 'cursor-pointer'}`}
    >
      {/* 4:3 image area */}
      <div className="relative w-full aspect-[4/3] bg-gradient-to-br from-primary/10 to-primary/5">
        {menuItem.imageUrl && !imageBroken ? (
          <Image
            src={menuItem.imageUrl}
            alt={menuItem.name}
            fill
            className="object-cover"
            sizes="(max-width: 768px) 50vw, 33vw"
            onError={() => setImageBroken(true)}
          />
        ) : (
          <div className="absolute inset-0 flex items-center justify-center">
            <UtensilsCrossed size={32} className="text-primary/40" />
          </div>
        )}

        {/* Popular badge */}
        {popular && (
          <div className="absolute top-2 left-2 z-10 bg-orange-500 text-white text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full shadow-sm">
            Popular
          </div>
        )}

        {/* Quick add button for items without modifiers */}
        {!isUnavailable && !hasModifiers && (
          <button
            type="button"
            onClick={handleQuickAdd}
            aria-label={`Agregar ${menuItem.name} al carrito`}
            className="absolute bottom-2 right-2 z-10 flex items-center justify-center w-8 h-8 rounded-full bg-primary text-white shadow-md hover:scale-110 active:scale-95 transition-transform"
          >
            <Plus size={18} strokeWidth={2.5} />
          </button>
        )}

        {/* Sold out overlay */}
        {isUnavailable && (
          <div className="absolute inset-0 bg-black/60 flex items-center justify-center">
            <span className="text-white font-semibold text-sm">
              Agotado
            </span>
          </div>
        )}
      </div>

      {/* Info */}
      <div className="flex flex-col flex-1 p-3 gap-0.5">
        <h3 className="text-sm font-semibold leading-tight text-foreground line-clamp-1">
          {menuItem.name}
        </h3>
        {menuItem.description && (
          <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed">
            {menuItem.description}
          </p>
        )}
        <p className="mt-auto pt-1 text-sm font-semibold text-primary">
          ${menuItem.price.toFixed(2)}
        </p>
      </div>
    </div>
  );
}

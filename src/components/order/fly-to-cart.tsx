'use client';

// §9.2 Fly-to-cart microinteraction.
// A globally-mounted layer that listens for `vidana:fly-to-cart` window events
// and animates a small "+1" badge from the origin rect to the floating cart bar
// (identified by the `data-fly-to-cart-target` attribute). Respects
// `prefers-reduced-motion`: if reduced, dispatchers should skip firing.

import { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Plus } from 'lucide-react';

interface FlightDetail {
  x: number;
  y: number;
}

interface Flight {
  id: number;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
}

let nextId = 0;

export function FlyToCartLayer() {
  const [flights, setFlights] = useState<Flight[]>([]);

  useEffect(() => {
    function handler(e: Event) {
      const detail = (e as CustomEvent<FlightDetail>).detail;
      if (!detail) return;
      const target = document.querySelector('[data-fly-to-cart-target]') as HTMLElement | null;
      if (!target) return;
      const r = target.getBoundingClientRect();
      const toX = r.left + r.width / 2;
      const toY = r.top + r.height / 2;
      const id = ++nextId;
      setFlights((prev) => [...prev, { id, fromX: detail.x, fromY: detail.y, toX, toY }]);
      window.setTimeout(() => {
        setFlights((prev) => prev.filter((f) => f.id !== id));
      }, 700);
    }
    window.addEventListener('vidana:fly-to-cart', handler as EventListener);
    return () => window.removeEventListener('vidana:fly-to-cart', handler as EventListener);
  }, []);

  return (
    <div className="pointer-events-none fixed inset-0 z-[60]" aria-hidden="true">
      <AnimatePresence>
        {flights.map((f) => (
          <motion.div
            key={f.id}
            initial={{ x: f.fromX - 14, y: f.fromY - 14, scale: 0.6, opacity: 0 }}
            animate={{
              x: [f.fromX - 14, (f.fromX + f.toX) / 2 - 14, f.toX - 14],
              y: [f.fromY - 14, Math.min(f.fromY, f.toY) - 60, f.toY - 14],
              scale: [0.6, 1, 0.4],
              opacity: [0, 1, 0],
            }}
            transition={{ duration: 0.55, ease: [0.4, 0, 0.2, 1], times: [0, 0.6, 1] }}
            className="absolute top-0 left-0 h-7 w-7 rounded-full bg-primary text-white flex items-center justify-center shadow-lg"
          >
            <Plus className="h-4 w-4" strokeWidth={3} />
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}

export function flyToCartFromRect(rect: DOMRect) {
  // Honor reduced-motion at the call-site.
  if (typeof window === 'undefined') return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const x = rect.left + rect.width / 2;
  const y = rect.top + rect.height / 2;
  window.dispatchEvent(new CustomEvent<FlightDetail>('vidana:fly-to-cart', { detail: { x, y } }));
}

import type { SupplierPrice } from './types';

export function isQuoteExpired(p: SupplierPrice, now: Date = new Date()): boolean {
  if (!p.validUntil) return false;
  return new Date(p.validUntil).getTime() < now.getTime();
}

/** For a list of price records (all same catalogItemId), return the newest per supplier. */
export function getLatestPriceBySupplier(prices: SupplierPrice[]): Map<string, SupplierPrice> {
  const map = new Map<string, SupplierPrice>();
  for (const p of prices) {
    const prev = map.get(p.supplierId);
    if (!prev || new Date(p.enteredAt).getTime() > new Date(prev.enteredAt).getTime()) {
      map.set(p.supplierId, p);
    }
  }
  return map;
}

/** Lowest non-expired price. Undefined if none. */
export function getBestPrice(prices: SupplierPrice[], now: Date = new Date()): SupplierPrice | undefined {
  const latest = [...getLatestPriceBySupplier(prices).values()].filter((p) => !isQuoteExpired(p, now));
  if (latest.length === 0) return undefined;
  return latest.reduce((best, p) => (p.pricePerUnit < best.pricePerUnit ? p : best));
}

export interface CartLine {
  catalogItemId: string;
  quantity: number;
}

export interface PoLine {
  catalogItemId: string;
  catalogItemName: string;
  quantity: number;
  unit: string;
  unitCost: number;
  subtotal: number;
  supplierPriceId: string;
}

export interface PoGroup {
  supplierId: string;
  supplierName: string;
  lines: PoLine[];
  total: number;
}

/** Given a cart and a best-price map (catalogItemId -> SupplierPrice), group lines by best supplier. */
export function groupByBestSupplier(
  cart: CartLine[],
  bestPriceByItem: Map<string, SupplierPrice>
): PoGroup[] {
  const groups = new Map<string, PoGroup>();

  for (const line of cart) {
    const best = bestPriceByItem.get(line.catalogItemId);
    if (!best || !best.id) continue;

    const poLine: PoLine = {
      catalogItemId: line.catalogItemId,
      catalogItemName: best.catalogItemName,
      quantity: line.quantity,
      unit: best.unit,
      unitCost: best.pricePerUnit,
      subtotal: line.quantity * best.pricePerUnit,
      supplierPriceId: best.id,
    };

    const existing = groups.get(best.supplierId);
    if (existing) {
      existing.lines.push(poLine);
      existing.total += poLine.subtotal;
    } else {
      groups.set(best.supplierId, {
        supplierId: best.supplierId,
        supplierName: best.supplierName,
        lines: [poLine],
        total: poLine.subtotal,
      });
    }
  }

  return [...groups.values()];
}

import {
  getLatestPriceBySupplier,
  getBestPrice,
  isQuoteExpired,
  groupByBestSupplier,
} from '../price-utils';
import type { SupplierPrice } from '../types';

const now = new Date('2026-04-14T00:00:00Z').toISOString();
const yesterday = new Date('2026-04-13T00:00:00Z').toISOString();
const lastMonth = new Date('2026-03-14T00:00:00Z').toISOString();
const futureDate = new Date('2026-04-30T00:00:00Z').toISOString();
const pastDate = new Date('2026-04-01T00:00:00Z').toISOString();

const mk = (over: Partial<SupplierPrice>): SupplierPrice => ({
  id: 'p' + Math.random(),
  supplierId: 's1',
  supplierName: 'Sup1',
  catalogItemId: 'c1',
  catalogItemName: 'Jitomate',
  pricePerUnit: 20,
  unit: 'kg',
  quoteId: 'q1',
  enteredAt: now,
  enteredBy: 'u1',
  ...over,
});

describe('getLatestPriceBySupplier', () => {
  it('returns newest price per supplier for an item', () => {
    const prices = [
      mk({ supplierId: 'a', pricePerUnit: 20, enteredAt: lastMonth }),
      mk({ supplierId: 'a', pricePerUnit: 18, enteredAt: now }),
      mk({ supplierId: 'b', pricePerUnit: 22, enteredAt: yesterday }),
    ];
    const result = getLatestPriceBySupplier(prices);
    expect(result.size).toBe(2);
    expect(result.get('a')?.pricePerUnit).toBe(18);
    expect(result.get('b')?.pricePerUnit).toBe(22);
  });
});

describe('getBestPrice', () => {
  it('returns lowest price, ignoring expired', () => {
    const prices = [
      mk({ supplierId: 'a', pricePerUnit: 20 }),
      mk({ supplierId: 'b', pricePerUnit: 18 }),
      mk({ supplierId: 'c', pricePerUnit: 15, validUntil: pastDate }),
    ];
    const best = getBestPrice(prices, new Date('2026-04-14'));
    expect(best?.pricePerUnit).toBe(18);
    expect(best?.supplierId).toBe('b');
  });

  it('returns undefined when all prices are expired', () => {
    const prices = [mk({ validUntil: pastDate })];
    expect(getBestPrice(prices, new Date('2026-04-14'))).toBeUndefined();
  });
});

describe('isQuoteExpired', () => {
  it('returns false when no validUntil', () => {
    expect(isQuoteExpired(mk({}), new Date('2026-04-14'))).toBe(false);
  });
  it('returns true when validUntil < now', () => {
    expect(isQuoteExpired(mk({ validUntil: pastDate }), new Date('2026-04-14'))).toBe(true);
  });
  it('returns false when validUntil > now', () => {
    expect(isQuoteExpired(mk({ validUntil: futureDate }), new Date('2026-04-14'))).toBe(false);
  });
});

describe('groupByBestSupplier', () => {
  it('groups cart lines by the best supplier for each item', () => {
    const cart = [
      { catalogItemId: 'c1', quantity: 10 },
      { catalogItemId: 'c2', quantity: 5 },
    ];
    const allPrices = new Map<string, SupplierPrice>([
      ['c1', mk({ catalogItemId: 'c1', supplierId: 'a', supplierName: 'A', pricePerUnit: 15 })],
      ['c2', mk({ catalogItemId: 'c2', supplierId: 'b', supplierName: 'B', pricePerUnit: 50 })],
    ]);
    const groups = groupByBestSupplier(cart, allPrices);
    expect(groups).toHaveLength(2);
    expect(groups[0].supplierId).toBe('a');
    expect(groups[0].lines[0].subtotal).toBe(150);
    expect(groups[1].supplierId).toBe('b');
    expect(groups[1].lines[0].subtotal).toBe(250);
  });

  it('merges lines for same supplier into one group', () => {
    const cart = [
      { catalogItemId: 'c1', quantity: 10 },
      { catalogItemId: 'c2', quantity: 5 },
    ];
    const allPrices = new Map<string, SupplierPrice>([
      ['c1', mk({ catalogItemId: 'c1', supplierId: 'a', supplierName: 'A', pricePerUnit: 15 })],
      ['c2', mk({ catalogItemId: 'c2', supplierId: 'a', supplierName: 'A', pricePerUnit: 50 })],
    ]);
    const groups = groupByBestSupplier(cart, allPrices);
    expect(groups).toHaveLength(1);
    expect(groups[0].supplierId).toBe('a');
    expect(groups[0].lines).toHaveLength(2);
  });
});

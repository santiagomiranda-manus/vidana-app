'use client';

import { useMemo } from 'react';
import type { Ingredient, Recipe } from '@/lib/types';
import { useBestPrices } from '@/app/proveedores/components/hooks/useBestPrices';

export interface RecipeCostBreakdown {
  current: number;
  optimal: number;
  savings: number;
}

/**
 * For each recipe, compute current cost-per-portion and an "optimal"
 * cost-per-portion using the cheapest supplier price for each ingredient
 * that is linked to the shared catalog (catalogItemId).
 *
 * Falls back to the ingredient's own costPerUnit when no catalog link or
 * no best price is available, or when the best price is not lower.
 */
export function useOptimalRecipeCosts(
  recipes: Recipe[],
  ingredients: Ingredient[]
): Map<string, RecipeCostBreakdown> {
  const ingredientMap = useMemo(() => {
    const m = new Map<string, Ingredient>();
    for (const ing of ingredients) {
      if (ing.id) m.set(ing.id, ing);
    }
    return m;
  }, [ingredients]);

  // Only pull best prices for ingredients actually referenced by recipes.
  const catalogItemIds = useMemo(() => {
    const ids = new Set<string>();
    for (const recipe of recipes) {
      for (const ri of recipe.ingredients ?? []) {
        const ing = ingredientMap.get(ri.ingredientId);
        if (ing?.catalogItemId) ids.add(ing.catalogItemId);
      }
    }
    return [...ids];
  }, [recipes, ingredientMap]);

  const { data: bestPrices } = useBestPrices(catalogItemIds);

  return useMemo(() => {
    const result = new Map<string, RecipeCostBreakdown>();
    for (const recipe of recipes) {
      if (!recipe.id) continue;
      let currentTotal = 0;
      let optimalTotal = 0;
      for (const ri of recipe.ingredients ?? []) {
        const ing = ingredientMap.get(ri.ingredientId);
        if (!ing) continue;
        const currentUnit = ing.costPerUnit ?? 0;
        let optimalUnit = currentUnit;
        if (ing.catalogItemId) {
          const best = bestPrices.get(ing.catalogItemId);
          if (best && best.pricePerUnit < currentUnit) {
            optimalUnit = best.pricePerUnit;
          }
        }
        currentTotal += currentUnit * ri.quantity;
        optimalTotal += optimalUnit * ri.quantity;
      }
      const servings = recipe.servings > 0 ? recipe.servings : 1;
      const current = currentTotal / servings;
      const optimal = optimalTotal / servings;
      result.set(recipe.id, {
        current,
        optimal,
        savings: Math.max(0, current - optimal),
      });
    }
    return result;
  }, [recipes, ingredientMap, bestPrices]);
}

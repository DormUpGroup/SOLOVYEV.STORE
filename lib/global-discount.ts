import type { Product } from "@/lib/types";

/** Whole percent stored on the store. 0 means the general discount is off. */
export function normalizeGlobalDiscountPercent(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(100, Math.round(n));
}

/**
 * Price the customer pays before the first-order 15%.
 * A product's own discount is (original - price) / original.
 * The general percent is added to that and both are taken off the original price.
 * With no original price, the percent comes off the current price.
 * Must match stacked_unit_price() in SQL.
 */
/** Percent for this product. Unselected products stay at their own price. */
export function storeDiscountPercentFor(
  applies: boolean | null | undefined,
  globalPercent: number | null | undefined,
): number {
  return applies ? normalizeGlobalDiscountPercent(globalPercent) : 0;
}

export function stackedUnitPrice(
  price: number,
  originalPrice: number | null | undefined,
  globalPercent: number | null | undefined,
): number {
  const percent = normalizeGlobalDiscountPercent(globalPercent);
  if (!(price > 0) || percent <= 0) return price > 0 ? price : 0;
  const ownBase = originalPrice != null && originalPrice > price;
  const raw = ownBase
    ? price * 100 - originalPrice * percent
    : price * (100 - percent);
  if (raw <= 0) return 0;
  return Math.round(raw / 100);
}

/** Strikethrough price: the old price when it exists, otherwise the price before the general discount. */
export function compareAtPrice(
  price: number,
  originalPrice: number | null | undefined,
  globalPercent: number | null | undefined,
): number | undefined {
  const next = stackedUnitPrice(price, originalPrice, globalPercent);
  if (originalPrice != null && originalPrice > next) return originalPrice;
  if (next < price) return price;
  return undefined;
}

export function hasOwnDiscount(product: Pick<Product, "price" | "originalPrice">): boolean {
  return (
    product.price > 0 &&
    product.originalPrice != null &&
    product.originalPrice > product.price
  );
}

export function productsWithOwnDiscount<T extends Pick<Product, "price" | "originalPrice">>(
  products: T[],
): T[] {
  return products.filter(hasOwnDiscount);
}

export function productsZeroedByGlobalDiscount<T extends Pick<Product, "price" | "originalPrice">>(
  products: T[],
  globalPercent: number | null | undefined,
): T[] {
  return products.filter(
    (product) =>
      product.price > 0 &&
      stackedUnitPrice(product.price, product.originalPrice, globalPercent) === 0,
  );
}

export type ProductBrandFields = {
  brand: string;
  brandSecondary?: string | null;
  brands?: string[] | null;
};

export function normalizeBrandName(value: string | null | undefined): string {
  return (value ?? "").trim();
}

export function normalizeBrandSecondary(
  primary: string,
  secondary?: string | null,
): string | undefined {
  const value = normalizeBrandName(secondary);
  if (!value) return undefined;
  if (value.toLowerCase() === normalizeBrandName(primary).toLowerCase()) {
    return undefined;
  }
  return value;
}

export function normalizeBrandList(
  brands?: Array<string | null | undefined> | null,
  fallbackBrand?: string | null,
  fallbackSecondary?: string | null,
): string[] {
  const source =
    Array.isArray(brands) && brands.some((brand) => normalizeBrandName(brand))
      ? brands
      : [fallbackBrand, fallbackSecondary];
  const seen = new Set<string>();
  const result: string[] = [];

  for (const raw of source) {
    const value = normalizeBrandName(raw);
    if (!value) continue;
    const key = value.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(value);
  }

  return result;
}

export function getProductBrands(product: ProductBrandFields): string[] {
  return normalizeBrandList(product.brands, product.brand, product.brandSecondary);
}

export function productHasBrand(product: ProductBrandFields, brand: string): boolean {
  const target = normalizeBrandName(brand);
  if (!target) return false;
  return getProductBrands(product).some(
    (item) => item.toLowerCase() === target.toLowerCase(),
  );
}

export function formatProductBrand(product: ProductBrandFields): string {
  return getProductBrands(product).join(" / ");
}

export function getAvailableBrandNames(items: ProductBrandFields[]): string[] {
  const brands = new Set(items.flatMap((item) => getProductBrands(item)));
  return Array.from(brands).sort((a, b) => a.localeCompare(b));
}

export function countProductsForBrand(brand: string, items: ProductBrandFields[]): number {
  return items.filter((item) => productHasBrand(item, brand)).length;
}

export function filterProductsByBrand<T extends ProductBrandFields>(
  items: T[],
  brand: string,
): T[] {
  return items.filter((item) => productHasBrand(item, brand));
}

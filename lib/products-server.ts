import { unstable_cache } from "next/cache";
import { cache } from "react";
import productsData from "@/data/products.json";
import type { Product } from "@/lib/types";
import { isBrandNewProduct } from "@/lib/products";
import { isScheduledPublication } from "@/lib/product-publication";
import { inferClothingType } from "@/lib/clothing-types";
import { fetchProductsForPublic, fetchProductBySlug, fetchMadeToOrderProducts, fetchBrandNewProducts } from "@/lib/supabase-products";
import { isSupabaseConfigured, hasSupabaseServiceRole } from "@/lib/supabase";
import { withLastGood } from "@/lib/last-good";

export const STORE_TAG = "store";

function withClothingType(product: Product): Product {
  if (product.category !== "clothing") return product;
  return {
    ...product,
    clothingType: product.clothingType ?? inferClothingType(product.title, product.description),
  };
}

function jsonFallbackProducts(): Product[] {
  return (productsData as Product[])
    .filter((p) => p.source === "instagram" && p.status !== "draft" && !isScheduledPublication(p.publishAt))
    .map(withClothingType);
}

async function fetchProductsCached(): Promise<Product[]> {
  if (!isSupabaseConfigured() || !hasSupabaseServiceRole()) {
    console.warn("[store] SUPABASE_SERVICE_ROLE_KEY missing — serving JSON fallback for products");
    return jsonFallbackProducts();
  }
  // An empty result can mean every product is hidden. Do not revive seed copies.
  return fetchProductsForPublic();
}

const cachedProducts = unstable_cache(fetchProductsCached, ["store-public-products"], {
  tags: [STORE_TAG],
  revalidate: 60,
});

const cachedMadeToOrderProducts = unstable_cache(
  async () => {
    if (!isSupabaseConfigured() || !hasSupabaseServiceRole()) return [];
    return fetchMadeToOrderProducts();
  },
  ["store-public-made-to-order"],
  { tags: [STORE_TAG], revalidate: 60 },
);

const cachedBrandNewProducts = unstable_cache(
  async () => {
    if (!isSupabaseConfigured() || !hasSupabaseServiceRole()) {
      return jsonFallbackProducts().filter(isBrandNewProduct);
    }
    return fetchBrandNewProducts();
  },
  ["store-public-brand-new"],
  { tags: [STORE_TAG], revalidate: 60 },
);

export const getProducts = withLastGood("products", cachedProducts, [] as Product[]);
export const getMadeToOrderProducts = withLastGood("made-to-order", cachedMadeToOrderProducts, [] as Product[]);
export const getBrandNewProducts = withLastGood("brand-new", cachedBrandNewProducts, [] as Product[]);

function mergeProductsById(...lists: Product[][]): Product[] {
  const seen = new Set<number>();
  const merged: Product[] = [];
  for (const list of lists) {
    for (const product of list) {
      if (seen.has(product.id)) continue;
      seen.add(product.id);
      merged.push(product);
    }
  }
  return merged;
}

async function fetchBrandCatalogProducts(): Promise<Product[]> {
  const [catalog, brandNew, madeToOrder] = await Promise.all([
    fetchProductsCached(),
    cachedBrandNewProducts(),
    cachedMadeToOrderProducts(),
  ]);
  return mergeProductsById(catalog, brandNew, madeToOrder);
}

export const getBrandCatalogProducts = withLastGood(
  "brand catalog",
  unstable_cache(fetchBrandCatalogProducts, ["store-brand-catalog-products"], {
    tags: [STORE_TAG],
    revalidate: 60,
  }),
  [] as Product[],
);

export const getProductBySlugFromStore = cache(async (slug: string): Promise<Product | undefined> => {
  if (isSupabaseConfigured() && hasSupabaseServiceRole()) {
    return (await fetchProductBySlug(slug)) ?? undefined;
  }
  return jsonFallbackProducts().find((p) => p.slug === slug);
});

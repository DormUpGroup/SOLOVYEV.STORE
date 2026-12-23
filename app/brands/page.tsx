import type { Metadata } from "next";
import { BrandsPageClient } from "@/components/pages/BrandsPageClient";
import { getBrandsDirectory } from "@/lib/products";
import { getBrandCatalogProducts } from "@/lib/data/store";
import { getBrandLogos } from "@/lib/brand-logos";
import "@/styles/brands.css";

export const dynamic = "force-dynamic";

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "https://solovyev.store";

export async function generateMetadata(): Promise<Metadata> {
  const [products, logos] = await Promise.all([
    getBrandCatalogProducts(),
    getBrandLogos(),
  ]);
  const brands = getBrandsDirectory(products, logos);

  return {
    title: "Brands",
    description:
      "Browse authentic streetwear and sneaker brands at SOLOVYEV STORE — Gucci, Nike, Supreme, and more.",
    alternates: { canonical: `${siteUrl}/brands` },
    openGraph: {
      title: "Brands | SOLOVYEV STORE",
      description: `${brands.length} brands available.`,
      url: `${siteUrl}/brands`,
    },
  };
}

export default async function BrandsPage() {
  const [products, logos] = await Promise.all([
    getBrandCatalogProducts(),
    getBrandLogos(),
  ]);
  return <BrandsPageClient products={products} logos={logos} />;
}

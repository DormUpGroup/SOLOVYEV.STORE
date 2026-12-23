"use client";

import { useMemo, useState } from "react";
import type { Product } from "@/lib/types";
import { getAvailableBrandNames } from "@/lib/product-brands";
import {
  getBrandLogoPath,
  hasKnownBrandLogo,
  resolveBrandSlug,
  type BrandLogoMap,
} from "@/lib/products";
import { BrandLogoUpload } from "./BrandLogoUpload";

interface BrandsTabProps {
  products: Product[];
  uploadedLogos: BrandLogoMap;
  logosReady: boolean;
  showToast: (msg: string, ok?: boolean) => void;
  onLogoUploaded: (slug: string, logoUrl: string) => void;
}

export function BrandsTab({
  products,
  uploadedLogos,
  logosReady,
  showToast,
  onLogoUploaded,
}: BrandsTabProps) {
  const brands = useMemo(() => getAvailableBrandNames(products), [products]);
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return brands;
    return brands.filter((brand) => brand.toLowerCase().includes(q));
  }, [brands, query]);

  return (
    <div className="space-y-4">
      <p className="text-sm text-admin-muted">
        Upload a logo for each brand. The file is trimmed and fitted automatically, then shown on the site.
      </p>
      <input
        className="admin-input max-w-md"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Search brands"
        aria-label="Search brands"
      />
      {!logosReady ? <p className="text-sm text-admin-muted">Loading logos…</p> : null}
      <ul className="space-y-3">
        {filtered.map((brand) => {
          const slug = resolveBrandSlug(brand);
          const known = hasKnownBrandLogo(brand, uploadedLogos);
          const logoUrl = known ? getBrandLogoPath(brand, uploadedLogos) : undefined;
          return (
            <li
              key={brand}
              className="admin-card flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div>
                <p className="font-medium text-admin-text">{brand}</p>
                <p className="text-xs text-admin-muted">{slug}</p>
                {logosReady && !known ? (
                  <p className="mt-1 text-xs text-admin-danger">Logo missing</p>
                ) : null}
              </div>
              <BrandLogoUpload
                brandName={brand}
                slug={slug}
                logoUrl={logoUrl}
                onUploaded={(savedSlug, logoUrlNext) => {
                  onLogoUploaded(savedSlug, logoUrlNext);
                  showToast(`Logo saved for ${brand} and updated on the site`);
                }}
              />
            </li>
          );
        })}
      </ul>
      {!filtered.length ? (
        <p className="text-sm text-admin-muted">No brands match this search.</p>
      ) : null}
    </div>
  );
}

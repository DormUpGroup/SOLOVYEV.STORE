"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { Product } from "@/lib/types";
import { getAvailableBrandNames } from "@/lib/product-brands";
import {
  getBrandLogoPath,
  hasKnownBrandLogo,
  resolveBrandSlug,
  type BrandLogoMap,
} from "@/lib/products";
import { fetchAdminBrandLogos } from "@/lib/admin-brand-logo-upload-client";
import { BrandLogoUpload } from "./BrandLogoUpload";

interface BrandsTabProps {
  products: Product[];
  showToast: (msg: string, ok?: boolean) => void;
}

export function BrandsTab({ products, showToast }: BrandsTabProps) {
  const brands = useMemo(() => getAvailableBrandNames(products), [products]);
  const [uploaded, setUploaded] = useState<BrandLogoMap>({});
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);

  const loadLogos = useCallback(async () => {
    setLoading(true);
    try {
      setUploaded(await fetchAdminBrandLogos());
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to load brand logos", false);
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadLogos();
  }, [loadLogos]);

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
      {loading ? <p className="text-sm text-admin-muted">Loading logos…</p> : null}
      <ul className="space-y-3">
        {filtered.map((brand) => {
          const slug = resolveBrandSlug(brand);
          const known = hasKnownBrandLogo(brand, uploaded);
          const logoUrl = known ? getBrandLogoPath(brand, uploaded) : undefined;
          return (
            <li
              key={brand}
              className="admin-card flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div>
                <p className="font-medium text-admin-text">{brand}</p>
                <p className="text-xs text-admin-muted">{slug}</p>
                {!loading && !known ? (
                  <p className="mt-1 text-xs text-admin-danger">Logo missing</p>
                ) : null}
              </div>
              <BrandLogoUpload
                brandName={brand}
                slug={slug}
                logoUrl={logoUrl}
                onUploaded={(savedSlug, logoUrlNext) => {
                  setUploaded((prev) => ({ ...prev, [savedSlug]: logoUrlNext }));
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

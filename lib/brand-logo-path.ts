export type BrandLogoMap = Record<string, string>;

const BRAND_SLUG_ALIASES: Record<string, string> = {
  "d-and-g": "dandg",
  "d-g": "dandg",
  "cp-company": "c-p-company",
};

export function brandNameToSlug(brand: string): string {
  return brand
    .trim()
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function resolveBrandSlug(brand: string): string {
  const slug = brandNameToSlug(brand);
  return BRAND_SLUG_ALIASES[slug] ?? slug;
}

export function lookupBrandLogo(
  map: BrandLogoMap | undefined,
  brand: string,
): string | undefined {
  if (!map) return undefined;
  const slug = brandNameToSlug(brand);
  const resolvedSlug = resolveBrandSlug(brand);
  const compactSlug = resolvedSlug.replace(/-/g, "");
  return map[slug] ?? map[resolvedSlug] ?? map[compactSlug];
}

export function resolveBrandLogoPath(
  brand: string,
  staticLogos: BrandLogoMap,
  uploaded: BrandLogoMap | undefined,
  staticVersion: string,
): string {
  const uploadedPath = lookupBrandLogo(uploaded, brand);
  if (uploadedPath) return uploadedPath;

  const resolvedSlug = resolveBrandSlug(brand);
  const path =
    lookupBrandLogo(staticLogos, brand) ?? `/assets/brands/${resolvedSlug}.svg`;
  const joiner = path.includes("?") ? "&" : "?";
  return `${path}${joiner}v=${staticVersion}`;
}

export function hasKnownBrandLogo(
  brand: string,
  staticLogos: BrandLogoMap,
  uploaded?: BrandLogoMap,
): boolean {
  return Boolean(lookupBrandLogo(uploaded, brand) ?? lookupBrandLogo(staticLogos, brand));
}

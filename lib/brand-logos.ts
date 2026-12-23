import { MAX_UPLOAD_BYTES } from "@/lib/image-optimize";
import { normalizeBrandLogo } from "@/lib/brand-logo-normalize";
import {
  brandLogoStoragePath,
  extensionForBrandLogoMime,
  isIncomingBrandLogoPath,
  mimeForIncomingPath,
  PRODUCT_BUCKET,
} from "@/lib/incoming-upload";
import { resolveBrandSlug, type BrandLogoMap } from "@/lib/products";
import { getSupabaseAdmin, hasSupabaseServiceRole, isSupabaseConfigured } from "@/lib/supabase";
import { deleteStorageUrl, parseSupabaseStorageUrl } from "@/lib/supabase-storage";

const BRAND_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

type BrandLogoRow = {
  slug: string;
  brand_name: string;
  logo_url: string;
  updated_at: string;
};

export function isValidBrandSlug(slug: string): boolean {
  return BRAND_SLUG_PATTERN.test(slug);
}

export function cacheBustLogoUrl(url: string, version: string): string {
  const joiner = url.includes("?") ? "&" : "?";
  return `${url}${joiner}v=${encodeURIComponent(version)}`;
}

async function fetchBrandLogosFromDb(): Promise<BrandLogoMap> {
  if (!isSupabaseConfigured() || !hasSupabaseServiceRole()) return {};

  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from("brand_logos")
    .select("slug, logo_url, updated_at");

  if (error || !data) {
    if (error) console.warn("[brand-logos] read failed:", error.message);
    return {};
  }

  const logos: BrandLogoMap = {};
  for (const row of data as BrandLogoRow[]) {
    if (!row.slug || !row.logo_url) continue;
    logos[row.slug] = cacheBustLogoUrl(row.logo_url, row.updated_at || "1");
  }
  return logos;
}

/** Read logos on every request so a saved upload is visible without Publish. */
export async function getBrandLogos(): Promise<BrandLogoMap> {
  return fetchBrandLogosFromDb();
}

export async function listBrandLogosAdmin(): Promise<BrandLogoMap> {
  if (!isSupabaseConfigured() || !hasSupabaseServiceRole()) {
    throw new Error("Storage is not configured");
  }

  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from("brand_logos")
    .select("slug, logo_url, updated_at");

  if (error) throw new Error(error.message);

  const logos: BrandLogoMap = {};
  for (const row of (data ?? []) as BrandLogoRow[]) {
    if (!row.slug || !row.logo_url) continue;
    logos[row.slug] = cacheBustLogoUrl(row.logo_url, row.updated_at || "1");
  }
  return logos;
}

export async function createIncomingBrandLogoUpload(
  mime: string,
  size: number,
): Promise<{ path: string; token: string }> {
  const ext = extensionForBrandLogoMime(mime);
  if (!ext) {
    throw new Error(`Invalid type: ${mime || "unknown"} (allowed: JPEG, PNG, WebP, SVG)`);
  }
  if (!Number.isFinite(size) || size <= 0 || size > MAX_UPLOAD_BYTES) {
    throw new Error("File too large (max 4MB)");
  }

  const path = `incoming-brand/${crypto.randomUUID()}.${ext}`;
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase.storage.from(PRODUCT_BUCKET).createSignedUploadUrl(path);
  if (error || !data?.token || !isIncomingBrandLogoPath(data.path)) {
    throw new Error(error?.message || "Could not start upload");
  }
  return { path: data.path, token: data.token };
}

async function uploadNormalizedBrandLogo(slug: string, buffer: Buffer): Promise<string> {
  const supabase = getSupabaseAdmin();
  const path = brandLogoStoragePath(slug);
  const uploadBody = Uint8Array.from(buffer);
  const { error } = await supabase.storage.from(PRODUCT_BUCKET).upload(path, uploadBody, {
    contentType: "image/png",
    upsert: true,
    cacheControl: "60",
  });
  if (error) throw new Error(error.message);
  const { data } = supabase.storage.from(PRODUCT_BUCKET).getPublicUrl(path);
  return data.publicUrl;
}

export async function finalizeBrandLogoUpload(input: {
  path: string;
  slug: string;
  brandName: string;
}): Promise<{ slug: string; logoUrl: string }> {
  const slug = resolveBrandSlug(input.slug || input.brandName);
  const brandName = input.brandName.trim();
  if (!brandName) throw new Error("Invalid brand name");
  if (!isValidBrandSlug(slug)) throw new Error("Invalid brand slug");
  if (!isIncomingBrandLogoPath(input.path)) throw new Error("Invalid upload");

  const supabase = getSupabaseAdmin();
  const bucket = supabase.storage.from(PRODUCT_BUCKET);
  const info = await bucket.info(input.path);
  if (!info.error && info.data?.size && info.data.size > MAX_UPLOAD_BYTES) {
    await bucket.remove([input.path]);
    throw new Error("File too large (max 4MB)");
  }

  const downloaded = await bucket.download(input.path);
  if (downloaded.error || !downloaded.data) {
    throw new Error(downloaded.error?.message || "Uploaded file was not found");
  }

  try {
    const raw = Buffer.from(await downloaded.data.arrayBuffer());
    if (raw.length > MAX_UPLOAD_BYTES) {
      throw new Error("File too large (max 4MB)");
    }
    const mime = mimeForIncomingPath(input.path);
    let normalized: Buffer;
    try {
      normalized = await normalizeBrandLogo(raw, mime);
    } catch (err) {
      const message = err instanceof Error ? err.message : "";
      if (/pixel limit|Input image exceeds/i.test(message)) {
        throw new Error("Invalid logo: image is too large to process");
      }
      throw new Error("Invalid logo file");
    }
    const logoUrl = await uploadNormalizedBrandLogo(slug, normalized);

    const { data: existing } = await supabase
      .from("brand_logos")
      .select("logo_url")
      .eq("slug", slug)
      .maybeSingle();

    const { error } = await supabase.from("brand_logos").upsert(
      {
        slug,
        brand_name: brandName,
        logo_url: logoUrl,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "slug" },
    );
    if (error) throw new Error(error.message);

    const previous = existing?.logo_url;
    if (previous && previous !== logoUrl) {
      const parsed = parseSupabaseStorageUrl(previous);
      if (parsed?.path !== brandLogoStoragePath(slug)) {
        await deleteStorageUrl(previous);
      }
    }

    return {
      slug,
      logoUrl: cacheBustLogoUrl(logoUrl, new Date().toISOString()),
    };
  } finally {
    await bucket.remove([input.path]).catch(() => undefined);
  }
}

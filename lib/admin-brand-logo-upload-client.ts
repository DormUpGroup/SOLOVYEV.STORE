import {
  isUploadTransportFailure,
  UPLOAD_NETWORK_MESSAGE,
  uploadFailureMessage,
} from "@/lib/browser-image-compress";
import { isIncomingBrandLogoPath, PRODUCT_BUCKET } from "@/lib/incoming-upload";
import { createClient, hasSupabaseBrowserConfig } from "@/utils/supabase/client";

const MAX_LOGO_BYTES = 4 * 1024 * 1024;
const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/svg+xml"]);

type Ticket = { path?: string; token?: string; error?: string };
type Finished = { slug?: string; logoUrl?: string; error?: string };

function mimeFromFile(file: File): string {
  const type = (file.type || "").toLowerCase();
  if (ALLOWED_TYPES.has(type)) return type;
  if (/\.svg$/i.test(file.name)) return "image/svg+xml";
  if (/\.png$/i.test(file.name)) return "image/png";
  if (/\.webp$/i.test(file.name)) return "image/webp";
  if (/\.jpe?g$/i.test(file.name)) return "image/jpeg";
  return type;
}

async function postBrandLogoJson<T extends { error?: string }>(body: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch("/api/admin/brand-logos", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch (err) {
    throw new Error(uploadFailureMessage(err, "Upload failed"));
  }

  const raw = await res.text();
  let json: T = {} as T;
  try {
    json = raw ? (JSON.parse(raw) as T) : ({} as T);
  } catch {
    /* HTML or empty — fall through to the status */
  }
  if (!res.ok) {
    const httpFallback = `HTTP ${res.status}`;
    const text = raw && !raw.trim().startsWith("<") ? raw : "";
    throw new Error(json.error || text || httpFallback);
  }
  return json;
}

export async function fetchAdminBrandLogos(): Promise<Record<string, string>> {
  const res = await fetch("/api/admin/brand-logos");
  const json = (await res.json()) as { logos?: Record<string, string>; error?: string };
  if (!res.ok) throw new Error(json.error || "Failed to load brand logos");
  return json.logos ?? {};
}

/** Upload a brand logo as-is so PNG/SVG transparency is preserved. */
export async function uploadAdminBrandLogo(
  file: File,
  brandName: string,
  slug: string,
): Promise<{ slug: string; logoUrl: string }> {
  const mime = mimeFromFile(file);
  if (!ALLOWED_TYPES.has(mime)) {
    throw new Error("Use a PNG, JPEG, WebP, or SVG logo");
  }
  if (file.size <= 0 || file.size > MAX_LOGO_BYTES) {
    throw new Error("Logo file is too large (max 4MB)");
  }

  try {
    const ticket = await postBrandLogoJson<Ticket>({
      type: mime,
      size: file.size,
    });
    if (!ticket.path || !ticket.token || !isIncomingBrandLogoPath(ticket.path)) {
      throw new Error("Upload failed: server did not start the upload");
    }
    if (!hasSupabaseBrowserConfig()) {
      throw new Error("Upload failed: storage is not configured");
    }

    let uploaded: { error: { message: string } | null };
    try {
      const supabase = createClient();
      uploaded = await supabase.storage.from(PRODUCT_BUCKET).uploadToSignedUrl(
        ticket.path,
        ticket.token,
        file,
        {
          contentType: mime,
          cacheControl: "31536000",
          upsert: false,
        },
      );
    } catch (err) {
      throw new Error(uploadFailureMessage(err, "Upload failed"));
    }
    if (uploaded.error) {
      throw new Error(uploadFailureMessage(uploaded.error.message, "Upload failed"));
    }

    const done = await postBrandLogoJson<Finished>({
      path: ticket.path,
      slug,
      brandName,
    });
    if (!done.slug || !done.logoUrl) {
      throw new Error("Upload failed: server returned no logo URL");
    }
    await fetch("/api/admin/publish", { method: "POST" }).catch(() => undefined);
    return { slug: done.slug, logoUrl: done.logoUrl };
  } catch (err) {
    if (isUploadTransportFailure(err)) throw new Error(UPLOAD_NETWORK_MESSAGE);
    throw err instanceof Error ? err : new Error("Upload failed");
  }
}

import { MAX_UPLOAD_BYTES, optimizeImage } from "@/lib/image-optimize";
import {
  extensionForMime,
  isIncomingImagePath,
  mimeForIncomingPath,
  PRODUCT_BUCKET,
} from "@/lib/incoming-upload";
import { getSupabaseAdmin } from "@/lib/supabase";

export { PRODUCT_BUCKET };

export function parseSupabaseStorageUrl(
  url: string,
): { bucket: string; path: string } | null {
  try {
    const parsed = new URL(url);
    const marker = "/storage/v1/object/public/";
    const idx = parsed.pathname.indexOf(marker);
    if (idx === -1) return null;
    const rest = parsed.pathname.slice(idx + marker.length);
    const slash = rest.indexOf("/");
    if (slash === -1) return null;
    return {
      bucket: rest.slice(0, slash),
      path: decodeURIComponent(rest.slice(slash + 1)),
    };
  } catch {
    return null;
  }
}

export async function uploadToStorage(
  buffer: Buffer,
  contentType: string,
  ext: string,
  bucket = PRODUCT_BUCKET,
): Promise<string> {
  const supabase = getSupabaseAdmin();
  const path = `${crypto.randomUUID()}.${ext}`;
  // Copy into a plain ArrayBuffer-backed view. Some Sharp/Buffer instances can
  // expose SharedArrayBuffer, which Supabase's upload client rejects.
  const uploadBody = Uint8Array.from(buffer);
  const { error } = await supabase.storage.from(bucket).upload(path, uploadBody, {
    contentType,
    upsert: false,
    cacheControl: "31536000",
  });
  if (error) throw new Error(error.message);
  const { data } = supabase.storage.from(bucket).getPublicUrl(path);
  return data.publicUrl;
}

/** Short-lived slot. The browser uploads the bytes; this server never receives them. */
export async function createIncomingImageUpload(
  mime: string,
  size: number,
): Promise<{ path: string; token: string }> {
  const ext = extensionForMime(mime);
  if (!ext) {
    throw new Error(`Invalid type: ${mime || "unknown"} (allowed: JPEG, PNG, WebP, GIF)`);
  }
  if (!Number.isFinite(size) || size <= 0 || size > MAX_UPLOAD_BYTES) {
    throw new Error("File too large (max 4MB after compress)");
  }

  const path = `incoming/${crypto.randomUUID()}.${ext}`;
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase.storage.from(PRODUCT_BUCKET).createSignedUploadUrl(path);
  if (error || !data?.token || !isIncomingImagePath(data.path)) {
    throw new Error(error?.message || "Could not start upload");
  }
  return { path: data.path, token: data.token };
}

/** Download the browser upload, store a WebP, and remove the temporary object. */
export async function finalizeIncomingImage(path: string): Promise<string> {
  if (!isIncomingImagePath(path)) throw new Error("Invalid upload");

  const supabase = getSupabaseAdmin();
  const bucket = supabase.storage.from(PRODUCT_BUCKET);
  const info = await bucket.info(path);
  if (!info.error && info.data?.size && info.data.size > MAX_UPLOAD_BYTES) {
    await bucket.remove([path]);
    throw new Error("File too large (max 4MB after compress)");
  }

  const downloaded = await bucket.download(path);
  if (downloaded.error || !downloaded.data) {
    throw new Error(downloaded.error?.message || "Uploaded file was not found");
  }

  try {
    const raw = Buffer.from(await downloaded.data.arrayBuffer());
    if (raw.length > MAX_UPLOAD_BYTES) {
      throw new Error("File too large (max 4MB after compress)");
    }
    const mime = mimeForIncomingPath(path);
    const { buffer, contentType, ext } = await optimizeImage(raw, mime);
    return await uploadToStorage(buffer, contentType, ext);
  } finally {
    await bucket.remove([path]).catch(() => undefined);
  }
}

export async function deleteStorageUrl(url: string): Promise<void> {
  const parsed = parseSupabaseStorageUrl(url);
  if (!parsed) return;
  const supabase = getSupabaseAdmin();
  await supabase.storage.from(parsed.bucket).remove([parsed.path]);
}

export async function deleteStorageUrls(urls: string[]): Promise<void> {
  await Promise.allSettled(urls.map((url) => deleteStorageUrl(url)));
}

export async function deleteCloudinaryUrl(url: string): Promise<void> {
  if (!url.includes("cloudinary.com")) return;
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;
  if (!cloudName || !apiKey || !apiSecret) return;

  const match = url.match(/\/upload\/(?:v\d+\/)?(.+)\.[a-z]+$/i);
  if (!match?.[1]) return;
  const publicId = match[1];

  const timestamp = Math.floor(Date.now() / 1000);
  const toSign = `public_id=${publicId}&timestamp=${timestamp}${apiSecret}`;
  const encoder = new TextEncoder();
  const hash = await crypto.subtle.digest("SHA-1", encoder.encode(toSign));
  const signature = Array.from(new Uint8Array(hash))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  const body = new URLSearchParams({
    public_id: publicId,
    timestamp: String(timestamp),
    api_key: apiKey,
    signature,
  });

  await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/image/destroy`, {
    method: "POST",
    body,
  }).catch(() => undefined);
}

export async function deleteImageUrl(url: string): Promise<void> {
  await Promise.allSettled([deleteStorageUrl(url), deleteCloudinaryUrl(url)]);
}

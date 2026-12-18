import {
  compressImageForUpload,
  ImagePrepareError,
  isUploadTransportFailure,
  UPLOAD_NETWORK_MESSAGE,
  uploadFailureMessage,
} from "@/lib/browser-image-compress";
import { isIncomingImagePath, PRODUCT_BUCKET } from "@/lib/incoming-upload";
import { createClient, hasSupabaseBrowserConfig } from "@/utils/supabase/client";

type Ticket = { path?: string; token?: string; error?: string };
type Finished = { url?: string; urls?: string[]; error?: string };

async function postUploadJson<T extends { error?: string }>(body: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch("/api/admin/upload", {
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

/**
 * Photo bytes go straight to Storage. The Next.js function only sees a few
 * hundred bytes of JSON, so the platform body limit cannot reset the request.
 */
export async function uploadAdminImage(file: File): Promise<string> {
  const prepared = await compressImageForUpload(file);

  try {
    const ticket = await postUploadJson<Ticket>({
      type: prepared.type,
      size: prepared.size,
    });
    if (!ticket.path || !ticket.token || !isIncomingImagePath(ticket.path)) {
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
        prepared,
        {
          contentType: prepared.type || "application/octet-stream",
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

    const done = await postUploadJson<Finished>({ path: ticket.path });
    const url = done.url ?? done.urls?.[0];
    if (!url) throw new Error("Upload failed: server returned no image URL");
    return url;
  } catch (err) {
    if (err instanceof ImagePrepareError) throw err;
    if (isUploadTransportFailure(err)) throw new Error(UPLOAD_NETWORK_MESSAGE);
    throw err instanceof Error ? err : new Error("Upload failed");
  }
}

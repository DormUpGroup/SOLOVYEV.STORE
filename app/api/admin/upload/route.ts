import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { isAllowedImageMime, MAX_UPLOAD_BYTES, optimizeImage } from "@/lib/image-optimize";
import { uploadToStorage } from "@/lib/supabase-storage";

function errorMessage(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === "object" && err && "message" in err) {
    const msg = String((err as { message: unknown }).message);
    if (msg) return msg;
  }
  try {
    return JSON.stringify(err);
  } catch {
    return String(err);
  }
}

export async function POST(request: Request) {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized — sign in again" }, { status: 401 });
  }

  try {
    const formData = await request.formData();
    const entries = [
      ...formData.getAll("files"),
      ...formData.getAll("file"),
    ].filter((f): f is File => f instanceof File);

    if (!entries.length) {
      return NextResponse.json({ error: "No files selected" }, { status: 400 });
    }

    const urls: string[] = [];

    for (const file of entries) {
      const mime = (file.type || "").trim();
      if (!isAllowedImageMime(mime)) {
        return NextResponse.json(
          {
            error: `Invalid type: ${mime || "unknown"} (allowed: JPEG, PNG, WebP, GIF)`,
          },
          { status: 400 },
        );
      }
      if (file.size > MAX_UPLOAD_BYTES) {
        return NextResponse.json({ error: "File too large (max 4MB after compress)" }, { status: 400 });
      }

      try {
        const raw = Buffer.from(await file.arrayBuffer());
        const { buffer, contentType, ext } = await optimizeImage(raw, mime);
        const url = await uploadToStorage(buffer, contentType, ext);
        urls.push(url);
      } catch (err) {
        console.error("[POST /api/admin/upload] file failed:", file.name, err);
        return NextResponse.json(
          { error: `Upload failed for ${file.name || "image"}: ${errorMessage(err)}` },
          { status: 500 },
        );
      }
    }

    return NextResponse.json({ urls, url: urls[0] });
  } catch (err) {
    console.error("[POST /api/admin/upload] failed:", err);
    return NextResponse.json({ error: errorMessage(err) }, { status: 500 });
  }
}

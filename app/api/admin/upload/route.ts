import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { createIncomingImageUpload, finalizeIncomingImage } from "@/lib/supabase-storage";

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

function statusFor(message: string): number {
  if (
    message.startsWith("Invalid") ||
    message.startsWith("File too large") ||
    message.startsWith("Uploaded file")
  ) {
    return 400;
  }
  return 500;
}

/**
 * The image itself is uploaded by the browser to Storage with a signed URL.
 * This handler only issues that URL and later turns the object into WebP.
 * A multipart body used to die in front of the function, and Safari reported
 * "Load failed" with no server error.
 */
export async function POST(request: Request) {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized — sign in again" }, { status: 401 });
  }

  const contentType = request.headers.get("content-type") || "";
  if (!contentType.includes("application/json")) {
    return NextResponse.json({ error: "Expected a JSON upload request" }, { status: 415 });
  }

  try {
    const body = (await request.json()) as { path?: unknown; type?: unknown; size?: unknown };
    if (typeof body.path === "string" && body.path) {
      const url = await finalizeIncomingImage(body.path);
      return NextResponse.json({ url, urls: [url] });
    }

    const type = typeof body.type === "string" ? body.type : "";
    const size = typeof body.size === "number" ? body.size : Number(body.size);
    const ticket = await createIncomingImageUpload(type, size);
    return NextResponse.json(ticket);
  } catch (err) {
    const message = errorMessage(err);
    console.error("[POST /api/admin/upload] failed:", err);
    return NextResponse.json({ error: message }, { status: statusFor(message) });
  }
}

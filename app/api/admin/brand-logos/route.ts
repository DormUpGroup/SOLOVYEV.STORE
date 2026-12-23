import { NextResponse } from "next/server";
import { revalidateStore } from "@/lib/admin-api";
import { isAdminAuthenticated } from "@/lib/auth";
import {
  createIncomingBrandLogoUpload,
  finalizeBrandLogoUpload,
  listBrandLogosAdmin,
} from "@/lib/brand-logos";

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

export async function GET() {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const logos = await listBrandLogosAdmin();
    return NextResponse.json({ logos });
  } catch (err) {
    const message = errorMessage(err);
    console.error("[GET /api/admin/brand-logos] failed:", err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized — sign in again" }, { status: 401 });
  }

  const contentType = request.headers.get("content-type") || "";
  if (!contentType.includes("application/json")) {
    return NextResponse.json({ error: "Expected a JSON upload request" }, { status: 415 });
  }

  try {
    const body = (await request.json()) as {
      path?: unknown;
      type?: unknown;
      size?: unknown;
      slug?: unknown;
      brandName?: unknown;
    };

    if (typeof body.path === "string" && body.path) {
      const brandName = typeof body.brandName === "string" ? body.brandName : "";
      const slug = typeof body.slug === "string" ? body.slug : "";
      const saved = await finalizeBrandLogoUpload({
        path: body.path,
        slug,
        brandName,
      });
      revalidateStore();
      return NextResponse.json(saved);
    }

    const type = typeof body.type === "string" ? body.type : "";
    const size = typeof body.size === "number" ? body.size : Number(body.size);
    const ticket = await createIncomingBrandLogoUpload(type, size);
    return NextResponse.json(ticket);
  } catch (err) {
    const message = errorMessage(err);
    console.error("[POST /api/admin/brand-logos] failed:", err);
    return NextResponse.json({ error: message }, { status: statusFor(message) });
  }
}

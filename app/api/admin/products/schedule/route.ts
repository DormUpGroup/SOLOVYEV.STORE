import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { revalidateStore } from "@/lib/admin-api";
import { isValidPublicationTime } from "@/lib/product-publication";
import { setProductPublication } from "@/lib/supabase-products";

export async function POST(request: Request) {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await request.json().catch(() => null) as {
    ids?: unknown;
    publishAt?: unknown;
    draftStatus?: unknown;
  } | null;
  const { ids, publishAt, draftStatus = "available" } = body ?? {};
  if (!Array.isArray(ids) || !ids.length || !ids.every((id) => Number.isSafeInteger(id) && id > 0)) {
    return NextResponse.json({ error: "Select at least one valid product" }, { status: 400 });
  }
  if (!isValidPublicationTime(publishAt)) {
    return NextResponse.json({ error: "Choose a valid future publication time" }, { status: 400 });
  }
  if (draftStatus !== "available" && draftStatus !== "made_to_order" && draftStatus !== "brand_new") {
    return NextResponse.json({ error: "Invalid publication status" }, { status: 400 });
  }

  try {
    const products = await setProductPublication([...new Set<number>(ids)], publishAt, draftStatus);
    revalidateStore();
    return NextResponse.json({ products });
  } catch (error) {
    const code = error && typeof error === "object" && "code" in error ? error.code : null;
    if (code === "P0002") {
      return NextResponse.json({ error: "Some selected products no longer exist. Refresh the list." }, { status: 404 });
    }
    if (code === "22023") {
      return NextResponse.json({ error: "Choose a valid future publication time" }, { status: 400 });
    }
    console.error("[POST /api/admin/products/schedule] update failed:", error);
    return NextResponse.json({ error: "Publication update failed" }, { status: 500 });
  }
}

import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { revalidateStore } from "@/lib/admin-api";
import { isValidPublicationTime } from "@/lib/product-publication";
import {
  deleteProduct,
  fetchProductById,
  updateProduct,
  validateCategory,
  validateClothingType,
  validateStatus,
} from "@/lib/supabase-products";
import type { ClothingType } from "@/lib/clothing-types";
import { normalizeBrandList } from "@/lib/product-brands";
import type { ProductCategory, ProductStatus } from "@/lib/types";

type RouteContext = { params: Promise<{ id: string }> };

type PutBody = {
  title?: string;
  slug?: string;
  category?: ProductCategory;
  clothingType?: ClothingType | null;
  brand?: string;
  brandSecondary?: string | null;
  brands?: string[] | null;
  badge?: string;
  sizes?: string[];
  price?: number;
  originalPrice?: number | null;
  condition?: string;
  description?: string;
  status?: ProductStatus;
  publishAt?: string | null;
  sold?: boolean;
  instagramUrl?: string;
  sortOrder?: number;
  images?: Array<{
    id?: number;
    imageUrl: string;
    altText?: string;
    objectPosition?: string;
    cropZoom?: number;
    cropMode?: "cover" | "free";
  }>;
  imageIds?: number[];
};

export async function GET(_request: Request, context: RouteContext) {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { id } = await context.params;
  const product = await fetchProductById(Number(id));
  if (!product) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ product });
}

export async function PUT(request: Request, context: RouteContext) {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  const productId = Number(id);
  const body = (await request.json()) as PutBody;

  if (body.category && !validateCategory(body.category)) {
    return NextResponse.json({ error: "Invalid category" }, { status: 400 });
  }
  if ("clothingType" in body && !validateClothingType(body.clothingType)) {
    return NextResponse.json({ error: "Invalid clothing type" }, { status: 400 });
  }
  if (body.status && !validateStatus(body.status)) {
    return NextResponse.json({ error: "Invalid status" }, { status: 400 });
  }
  if (body.publishAt !== undefined && !isValidPublicationTime(body.publishAt)) {
    return NextResponse.json({ error: "Choose a valid future publication time" }, { status: 400 });
  }
  if (
    ("brands" in body || "brand" in body || "brandSecondary" in body) &&
    !normalizeBrandList(body.brands, body.brand, body.brandSecondary).length
  ) {
    return NextResponse.json({ error: "At least one brand is required" }, { status: 400 });
  }

  let product;
  try {
    product = await updateProduct(productId, body);
  } catch (err) {
    console.error("[PUT /api/admin/products/:id] updateProduct failed:", JSON.stringify(err));
    const message =
      err instanceof Error
        ? err.message
        : typeof err === "object" && err !== null && "message" in err
          ? String((err as { message: unknown }).message)
          : "Update failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }

  try {
    revalidateStore(product.slug);
  } catch (err) {
    console.warn("[PUT /api/admin/products/:id] revalidateStore failed (non-fatal):", err);
  }

  return NextResponse.json({ product });
}

export async function DELETE(_request: Request, context: RouteContext) {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  let slug: string | undefined;
  try {
    const existing = await fetchProductById(Number(id));
    slug = existing?.slug;
    await deleteProduct(Number(id));
  } catch (err) {
    console.error("[DELETE /api/admin/products/:id] deleteProduct failed:", JSON.stringify(err));
    const message =
      err instanceof Error
        ? err.message
        : typeof err === "object" && err !== null && "message" in err
          ? String((err as { message: unknown }).message)
          : "Delete failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }

  try {
    revalidateStore(slug);
  } catch (err) {
    console.warn("[DELETE /api/admin/products/:id] revalidateStore failed (non-fatal):", err);
  }

  return NextResponse.json({ ok: true });
}

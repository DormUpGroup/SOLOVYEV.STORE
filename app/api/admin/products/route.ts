import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { revalidateStore } from "@/lib/admin-api";
import { isValidPublicationTime } from "@/lib/product-publication";
import {
  createProduct,
  fetchProductsAdmin,
  validateCategory,
  validateClothingType,
  validateStatus,
} from "@/lib/supabase-products";
import type { ClothingType } from "@/lib/clothing-types";
import { normalizeBrandList } from "@/lib/product-brands";
import type { ProductCategory, ProductStatus } from "@/lib/types";

export async function GET() {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const products = await fetchProductsAdmin();
  return NextResponse.json({ products });
}

type PostBody = {
  title: string;
  slug?: string;
  category: ProductCategory;
  clothingType?: ClothingType | null;
  brand: string;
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
    imageUrl: string;
    altText?: string;
    objectPosition?: string;
    cropZoom?: number;
    cropMode?: "cover" | "free";
  }>;
};

export async function POST(request: Request) {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = (await request.json()) as PostBody;
  if (!body.title?.trim()) {
    return NextResponse.json({ error: "Title required" }, { status: 400 });
  }
  if (!validateCategory(body.category)) {
    return NextResponse.json({ error: "Invalid category" }, { status: 400 });
  }
  if (!validateClothingType(body.clothingType)) {
    return NextResponse.json({ error: "Invalid clothing type" }, { status: 400 });
  }
  if (body.status && !validateStatus(body.status)) {
    return NextResponse.json({ error: "Invalid status" }, { status: 400 });
  }
  if (body.publishAt !== undefined && !isValidPublicationTime(body.publishAt)) {
    return NextResponse.json({ error: "Choose a valid future publication time" }, { status: 400 });
  }
  if (!normalizeBrandList(body.brands, body.brand, body.brandSecondary).length) {
    return NextResponse.json({ error: "At least one brand is required" }, { status: 400 });
  }

  let product;
  try {
    product = await createProduct({ ...body, source: "admin" });
  } catch (err) {
    console.error("[POST /api/admin/products] createProduct failed:", JSON.stringify(err));
    const message =
      err instanceof Error
        ? err.message
        : typeof err === "object" && err !== null && "message" in err
          ? String((err as { message: unknown }).message)
          : "Create failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }

  try {
    revalidateStore(product.slug);
  } catch (err) {
    console.warn("[POST /api/admin/products] revalidateStore failed (non-fatal):", err);
  }

  return NextResponse.json({ product }, { status: 201 });
}

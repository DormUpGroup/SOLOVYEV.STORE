import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { revalidateStore } from "@/lib/admin-api";
import { normalizeGlobalDiscountPercent } from "@/lib/global-discount";
import { normalizeStoreConfig } from "@/lib/store-config";
import type { StoreConfig } from "@/lib/types";
import { createServiceClient } from "@/utils/supabase/admin";

export async function POST(request: Request) {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = (await request.json()) as { percent?: unknown; productIds?: unknown };
  const percent = normalizeGlobalDiscountPercent(body.percent);
  const productIds = Array.isArray(body.productIds)
    ? [...new Set(body.productIds.map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0))]
    : [];

  if (percent > 0 && productIds.length === 0) {
    return NextResponse.json({ error: "Select at least one product." }, { status: 400 });
  }

  const supabase = createServiceClient();
  const { data: existing, error: readError } = await supabase
    .from("store_config")
    .select("data")
    .eq("id", 1)
    .maybeSingle();
  if (readError) return NextResponse.json({ error: readError.message }, { status: 500 });

  const config = normalizeStoreConfig({
    ...((existing?.data ?? {}) as StoreConfig),
    globalDiscountPercent: percent,
  });
  const { error: configError } = await supabase
    .from("store_config")
    .upsert({ id: 1, data: config });
  if (configError) return NextResponse.json({ error: configError.message }, { status: 500 });

  const cleared = await supabase
    .from("products")
    .update({ store_discount: false })
    .not("id", "is", null);
  if (cleared.error) {
    const missing = /store_discount/i.test(cleared.error.message);
    return NextResponse.json(
      {
        error: missing
          ? "Run migration 018_store_discount_products.sql first."
          : cleared.error.message,
      },
      { status: 500 },
    );
  }

  if (percent > 0) {
    const marked = await supabase
      .from("products")
      .update({ store_discount: true })
      .in("id", productIds);
    if (marked.error) return NextResponse.json({ error: marked.error.message }, { status: 500 });
  }

  revalidateStore();
  return NextResponse.json({
    config,
    productIds: percent > 0 ? productIds : [],
  });
}

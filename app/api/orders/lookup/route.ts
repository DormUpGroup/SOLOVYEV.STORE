import { NextResponse, type NextRequest } from "next/server";
import { createServiceClient } from "@/utils/supabase/admin";
import { israelPhoneLocal } from "@/lib/grow/client";
import { orderChargeAmount } from "@/lib/checkout/shipping";
import { normalizeOrderRef } from "@/lib/checkout/order-ref";
import { clientIp, createRateLimiter } from "@/lib/rate-limit";

const allowLookup = createRateLimiter(10, 10 * 60 * 1000);

type LookupRow = {
  order_ref: string;
  status: string;
  created_at: string;
  currency_symbol: string;
  subtotal: number | string;
  discount_amount: number | string | null;
  shipping_method: string | null;
  shipping_amount: number | string | null;
  tracking_code: string | null;
  customer_phone: string | null;
  order_items: Array<{
    id: number;
    product_title: string;
    product_slug: string;
    product_image: string | null;
    size: string;
    quantity: number;
    unit_price: number | string;
  }>;
};

export async function POST(request: NextRequest) {
  if (!allowLookup(clientIp(request.headers))) {
    return NextResponse.json({ error: "too_many" }, { status: 429 });
  }

  const body = await request.json().catch(() => ({})) as { orderRef?: unknown; phone?: unknown };
  const orderRef = normalizeOrderRef(body.orderRef);
  const phone = israelPhoneLocal(typeof body.phone === "string" ? body.phone : null);
  const notFound = NextResponse.json({ error: "not_found" }, { status: 404 });
  if (!orderRef || !phone) return notFound;

  const admin = createServiceClient();
  const { data, error } = await admin
    .from("orders")
    .select(
      "order_ref,status,created_at,currency_symbol,subtotal,discount_amount,shipping_method,shipping_amount,tracking_code,customer_phone,order_items(id,product_title,product_slug,product_image,size,quantity,unit_price)",
    )
    .eq("order_ref", orderRef)
    .maybeSingle();
  if (error) {
    console.error("order lookup failed:", error);
    return notFound;
  }

  const row = data as LookupRow | null;
  if (!row || israelPhoneLocal(row.customer_phone) !== phone) return notFound;

  const subtotal = Number(row.subtotal);
  const shippingAmount = Number(row.shipping_amount ?? 0);
  return NextResponse.json({
    order: {
      orderRef: row.order_ref,
      status: row.status,
      createdAt: row.created_at,
      currencySymbol: row.currency_symbol,
      subtotal,
      discountAmount: Number(row.discount_amount ?? 0),
      shippingMethod: row.shipping_method,
      shippingAmount,
      total: orderChargeAmount(subtotal, shippingAmount),
      trackingCode: row.tracking_code,
      items: (row.order_items ?? []).map((item) => ({
        id: item.id,
        title: item.product_title,
        slug: item.product_slug,
        image: item.product_image ?? "",
        size: item.size,
        quantity: item.quantity,
        unitPrice: Number(item.unit_price),
      })),
    },
  });
}

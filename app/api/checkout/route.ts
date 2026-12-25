import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/utils/supabase/server";
import { createServiceClient } from "@/utils/supabase/admin";
import { getConfig } from "@/lib/data/store";
import { normalizeCheckoutItems } from "@/lib/checkout/cart";
import {
  isShippingMethod,
  shippingAmountFor,
  orderChargeAmount,
} from "@/lib/checkout/shipping";
import {
  createGrowPaymentProcess,
  growFullName,
  isGrowApiConfigured,
  isGrowConfigured,
  israelPhoneLocal,
} from "@/lib/grow/client";
import { createMakePaymentLink } from "@/lib/grow/make";
import {
  applyFirstOrderDiscount,
  FIRST_ORDER_DISCOUNT_USED_FILTER,
} from "@/lib/first-order-discount";
import { clientIp, createRateLimiter } from "@/lib/rate-limit";

const allowGuestCheckout = createRateLimiter(10, 10 * 60 * 1000);

export async function POST(request: NextRequest) {
  if (!isGrowConfigured()) {
    return NextResponse.json(
      { error: "Card payments are not configured yet." },
      { status: 503 },
    );
  }

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user && !allowGuestCheckout(clientIp(request.headers))) {
    return NextResponse.json({ error: "too_many" }, { status: 429 });
  }

  const body = await request.json() as {
    items?: unknown;
    shippingMethod?: unknown;
    fullName?: unknown;
    phone?: unknown;
  };
  const items = normalizeCheckoutItems(body.items);
  if (!items) return NextResponse.json({ error: "Invalid cart" }, { status: 400 });
  if (!isShippingMethod(body.shippingMethod)) {
    return NextResponse.json({ error: "Invalid shipping method" }, { status: 400 });
  }

  const { data: profile } = user
    ? await supabase
      .from("profiles")
      .select("display_name,phone,email")
      .eq("id", user.id)
      .maybeSingle()
    : { data: null };

  const enteredName = typeof body.fullName === "string" ? body.fullName.trim() : "";
  if (!user && !enteredName) {
    return NextResponse.json({ error: "Name required" }, { status: 400 });
  }
  const customerName = growFullName(enteredName || profile?.display_name || user?.email);
  const customerPhone = israelPhoneLocal(
    (typeof body.phone === "string" && body.phone) || profile?.phone,
  );
  if (!customerPhone) {
    return NextResponse.json({ error: "Israeli mobile phone required" }, { status: 400 });
  }

  const config = await getConfig();
  const admin = createServiceClient();
  const rpcItems = items.map(({ id, size, quantity }) => ({ product_id: id, size, quantity }));
  const { data, error } = user
    ? await supabase.rpc("create_checkout_order", {
      p_items: rpcItems,
      p_currency_code: config.currency.code,
      p_currency_symbol: config.currency.symbol,
      p_shipping_method: body.shippingMethod,
      p_shipping_amount: 0,
    })
    : await admin.rpc("create_guest_checkout_order", {
      p_items: rpcItems,
      p_currency_code: config.currency.code,
      p_currency_symbol: config.currency.symbol,
      p_shipping_method: body.shippingMethod,
      p_customer_name: enteredName.slice(0, 120),
      p_customer_phone: customerPhone,
    });
  if (error || !data?.[0]) {
    console.error("checkout order failed:", error);
    return NextResponse.json({ error: "order_failed" }, { status: 400 });
  }

  const order = data[0] as {
    order_id: string;
    order_ref: string;
    subtotal: number;
    discount_percent?: number;
    discount_amount?: number;
  };
  let productSubtotal = Number(order.subtotal);
  if (user && Number(order.discount_amount ?? 0) <= 0) {
    const prior = await admin
      .from("orders")
      .select("id", { count: "exact", head: true })
      .eq("user_id", user.id)
      .neq("id", order.order_id)
      .neq("status", "cancelled")
      .or(FIRST_ORDER_DISCOUNT_USED_FILTER);
    if (!prior.error && (prior.count ?? 0) === 0) {
      const sale = applyFirstOrderDiscount(productSubtotal);
      productSubtotal = sale.total;
      const { error: discountError } = await admin
        .from("orders")
        .update({
          subtotal: sale.total,
          discount_percent: sale.discountPercent,
          discount_amount: sale.discountAmount,
        })
        .eq("id", order.order_id);
      if (discountError) {
        await admin.from("orders").update({ status: "cancelled" }).eq("id", order.order_id);
        return NextResponse.json({ error: "order_failed" }, { status: 400 });
      }
    }
  }
  const shippingAmount = shippingAmountFor(body.shippingMethod, productSubtotal);
  const chargeAmount = orderChargeAmount(productSubtotal, shippingAmount);

  const { error: shippingError } = await admin
    .from("orders")
    .update({
      shipping_method: body.shippingMethod,
      shipping_amount: shippingAmount,
      customer_phone: customerPhone,
      customer_name: (enteredName || profile?.display_name || "").slice(0, 120) || null,
    })
    .eq("id", order.order_id);
  if (shippingError) {
    return NextResponse.json({ error: shippingError.message }, { status: 500 });
  }

  let session;
  try {
    const paymentInput = {
      amount: chargeAmount,
      orderRef: order.order_ref,
      orderId: order.order_id,
      customerName,
      // The Make scenario fails without an email; guests have none, so use the store inbox.
      customerEmail: profile?.email || user?.email || process.env.GUEST_ORDER_EMAIL?.trim() || null,
      customerPhone,
    };
    session = isGrowApiConfigured()
      ? await createGrowPaymentProcess(paymentInput)
      : await createMakePaymentLink(paymentInput);
  } catch (growError) {
    await admin.from("orders").update({ status: "cancelled" }).eq("id", order.order_id);
    const message = growError instanceof Error ? growError.message : "Payment session failed";
    return NextResponse.json({ error: message }, { status: 502 });
  }

  const { error: sessionError } = await admin
    .from("orders")
    .update({
      grow_process_id: session.processId,
      grow_process_token: session.processToken || null,
      grow_status: "pending",
    })
    .eq("id", order.order_id);
  if (sessionError) {
    await admin.from("orders").update({ status: "cancelled" }).eq("id", order.order_id);
    return NextResponse.json({ error: sessionError.message }, { status: 500 });
  }

  return NextResponse.json({
    orderId: order.order_id,
    orderRef: order.order_ref,
    subtotal: productSubtotal,
    shippingAmount,
    amount: chargeAmount,
    paymentUrl: session.paymentUrl,
  });
}

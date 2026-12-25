import { createServiceClient } from "@/utils/supabase/admin";
import type { OrderStatus } from "@/lib/types";
import {
  ORDER_STATUSES,
  isOrderStatus,
  type AdminOrderDetail,
  type AdminOrderItemRow,
  type AdminOrderRow,
  type AdminUserDetail,
  type AdminUserRow,
  type CommerceSummary,
} from "@/lib/admin/commerce-types";
import { buildAdminCustomerChatUrl } from "@/lib/whatsapp";

type ProfileRow = {
  id: string;
  email: string;
  display_name: string | null;
  phone: string | null;
  marketing_email_opt_in: boolean | null;
  marketing_email_opt_in_at: string | null;
  created_at: string;
};

type OrderRow = {
  id: string;
  user_id: string | null;
  customer_name?: string | null;
  order_ref: string;
  status: string;
  currency_code: string;
  currency_symbol: string;
  subtotal: number | string;
  discount_percent?: number | string;
  discount_amount?: number | string;
  whatsapp_url?: string | null;
  customer_phone?: string | null;
  admin_notes?: string | null;
  tracking_code?: string | null;
  shipping_method?: string | null;
  shipping_amount?: number | string | null;
  card_last4?: string | null;
  grow_transaction_id?: string | null;
  paid_at?: string | null;
  assignee?: string | null;
  created_at: string;
  updated_at: string;
  admin_seen_at?: string | null;
};

const ADMIN_ORDER_LIST_SELECT =
  "id,user_id,customer_name,order_ref,status,currency_code,currency_symbol,subtotal,discount_percent,discount_amount,created_at,updated_at,admin_seen_at,order_items(id)";
const ADMIN_ORDER_LIST_SELECT_LEGACY =
  "id,user_id,customer_name,order_ref,status,currency_code,currency_symbol,subtotal,discount_percent,discount_amount,created_at,updated_at,order_items(id)";

function isMissingAdminSeenColumn(
  error: { message?: string; code?: string; details?: string; hint?: string } | null,
): boolean {
  if (!error) return false;
  const text = `${error.message ?? ""} ${error.details ?? ""} ${error.hint ?? ""} ${error.code ?? ""}`;
  return /admin_seen_at/i.test(text);
}

type OrderItemRow = {
  id: number;
  product_id: number | null;
  product_title: string;
  product_slug: string;
  product_image: string;
  size: string;
  quantity: number;
  unit_price: number | string;
};

function mapOrderItem(row: OrderItemRow): AdminOrderItemRow {
  return {
    id: row.id,
    productId: row.product_id,
    productTitle: row.product_title,
    productSlug: row.product_slug,
    productImage: row.product_image ?? "",
    size: row.size ?? "",
    quantity: Number(row.quantity),
    unitPrice: Number(row.unit_price),
  };
}

function mapOrderRow(
  row: OrderRow,
  profile: { email?: string | null; display_name?: string | null } | null,
  itemCount = 0,
): AdminOrderRow {
  const status = isOrderStatus(row.status) ? row.status : "pending_payment";
  return {
    id: row.id,
    orderRef: row.order_ref,
    userId: row.user_id,
    isGuest: !row.user_id,
    customerEmail: profile?.email ?? null,
    customerName: profile?.display_name ?? row.customer_name ?? null,
    status,
    currencyCode: row.currency_code,
    currencySymbol: row.currency_symbol,
    subtotal: Number(row.subtotal),
    discountPercent: Number(row.discount_percent ?? 0),
    discountAmount: Number(row.discount_amount ?? 0),
    itemCount,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    adminSeenAt: row.admin_seen_at === undefined ? row.updated_at : row.admin_seen_at,
  };
}

export async function listAdminUsers(options: {
  page?: number;
  limit?: number;
  search?: string;
  hasOrders?: boolean;
}): Promise<{ users: AdminUserRow[]; total: number }> {
  const admin = createServiceClient();
  const page = Math.max(1, options.page ?? 1);
  const limit = Math.min(100, Math.max(1, options.limit ?? 25));
  const from = (page - 1) * limit;
  const to = from + limit - 1;
  const search = options.search?.trim() ?? "";

  let orderUserIds: string[] | null = null;
  if (options.hasOrders) {
    const { data: orderRows, error: orderIdsError } = await admin
      .from("orders")
      .select("user_id");
    if (orderIdsError) throw new Error(orderIdsError.message);
    orderUserIds = [
      ...new Set(
        (orderRows ?? [])
          .map((row) => row.user_id as string | null)
          .filter((id): id is string => Boolean(id)),
      ),
    ];
    if (!orderUserIds.length) return { users: [], total: 0 };
  }

  let query = admin
    .from("profiles")
    .select(
      "id,email,display_name,phone,marketing_email_opt_in,marketing_email_opt_in_at,created_at",
      { count: "exact" },
    )
    .order("created_at", { ascending: false });

  if (orderUserIds) {
    query = query.in("id", orderUserIds);
  }
  if (search) {
    const escaped = search.replace(/[%_,]/g, "");
    query = query.or(`email.ilike.%${escaped}%,display_name.ilike.%${escaped}%`);
  }

  const { data: profiles, error, count } = await query.range(from, to);
  if (error) throw new Error(error.message);

  const rows = (profiles ?? []) as ProfileRow[];
  if (!rows.length) return { users: [], total: count ?? 0 };

  const ids = rows.map((p) => p.id);
  const [ordersRes, favoritesRes, cartRes] = await Promise.all([
    admin.from("orders").select("user_id,created_at").in("user_id", ids),
    admin.from("favorites").select("user_id").in("user_id", ids),
    admin.from("cart_items").select("user_id").in("user_id", ids),
  ]);

  if (ordersRes.error) throw new Error(ordersRes.error.message);
  if (favoritesRes.error) throw new Error(favoritesRes.error.message);
  if (cartRes.error) throw new Error(cartRes.error.message);

  const ordersByUser = new Map<string, { count: number; lastAt: string | null }>();
  for (const order of ordersRes.data ?? []) {
    const current = ordersByUser.get(order.user_id) ?? { count: 0, lastAt: null };
    current.count += 1;
    if (!current.lastAt || order.created_at > current.lastAt) {
      current.lastAt = order.created_at;
    }
    ordersByUser.set(order.user_id, current);
  }

  const favoritesCount = new Map<string, number>();
  for (const row of favoritesRes.data ?? []) {
    favoritesCount.set(row.user_id, (favoritesCount.get(row.user_id) ?? 0) + 1);
  }

  const cartCount = new Map<string, number>();
  for (const row of cartRes.data ?? []) {
    cartCount.set(row.user_id, (cartCount.get(row.user_id) ?? 0) + 1);
  }

  const users: AdminUserRow[] = rows.map((profile) => {
    const orderMeta = ordersByUser.get(profile.id) ?? { count: 0, lastAt: null };
    return {
      id: profile.id,
      email: profile.email,
      displayName: profile.display_name,
      phone: profile.phone,
      marketingEmailOptIn: Boolean(profile.marketing_email_opt_in),
      marketingEmailOptInAt: profile.marketing_email_opt_in_at,
      createdAt: profile.created_at,
      ordersCount: orderMeta.count,
      lastOrderAt: orderMeta.lastAt,
      favoritesCount: favoritesCount.get(profile.id) ?? 0,
      cartItemsCount: cartCount.get(profile.id) ?? 0,
    };
  });

  return { users, total: count ?? users.length };
}

export async function getAdminUser(id: string): Promise<AdminUserDetail | null> {
  const admin = createServiceClient();
  const { data: profile, error } = await admin
    .from("profiles")
    .select(
      "id,email,display_name,phone,marketing_email_opt_in,marketing_email_opt_in_at,created_at",
    )
    .eq("id", id)
    .maybeSingle();

  if (error) throw new Error(error.message);
  if (!profile) return null;

  const list = await listAdminUsers({ page: 1, limit: 1, search: profile.email });
  const base =
    list.users.find((u) => u.id === id) ??
    ({
      id: profile.id,
      email: profile.email,
      displayName: profile.display_name,
      phone: profile.phone,
      marketingEmailOptIn: Boolean(profile.marketing_email_opt_in),
      marketingEmailOptInAt: profile.marketing_email_opt_in_at,
      createdAt: profile.created_at,
      ordersCount: 0,
      lastOrderAt: null,
      favoritesCount: 0,
      cartItemsCount: 0,
    } satisfies AdminUserRow);

  let { data: orders, error: ordersError } = await admin
    .from("orders")
    .select(ADMIN_ORDER_LIST_SELECT)
    .eq("user_id", id)
    .order("created_at", { ascending: false })
    .limit(20);

  if (ordersError && isMissingAdminSeenColumn(ordersError)) {
    const fallback = await admin
      .from("orders")
      .select(ADMIN_ORDER_LIST_SELECT_LEGACY)
      .eq("user_id", id)
      .order("created_at", { ascending: false })
      .limit(20);
    orders = fallback.data as typeof orders;
    ordersError = fallback.error;
  }

  if (ordersError) throw new Error(ordersError.message);

  const recentOrders = ((orders ?? []) as Array<OrderRow & { order_items?: { id: number }[] }>).map(
    (row) =>
      mapOrderRow(row, { email: profile.email, display_name: profile.display_name }, row.order_items?.length ?? 0),
  );

  return { ...base, recentOrders };
}

export async function listAdminOrders(options: {
  page?: number;
  limit?: number;
  status?: OrderStatus | "";
  search?: string;
  since?: string;
}): Promise<{ orders: AdminOrderRow[]; total: number }> {
  const admin = createServiceClient();
  const page = Math.max(1, options.page ?? 1);
  const limit = Math.min(100, Math.max(1, options.limit ?? 25));
  const from = (page - 1) * limit;
  const to = from + limit - 1;
  const search = options.search?.trim() ?? "";

  const runListQuery = (select: string) => {
    let query = admin
      .from("orders")
      .select(select, { count: "exact" })
      .order("created_at", { ascending: false })
      .range(from, to);

    if (options.status && isOrderStatus(options.status)) {
      query = query.eq("status", options.status);
    }
    if (options.since) {
      query = query.gte("created_at", options.since);
    }
    if (search) {
      const escaped = search.replace(/[%_,()"\\]/g, "");
      const filters = [`order_ref.ilike.%${escaped}%`, `customer_name.ilike.%${escaped}%`];
      const digits = escaped.replace(/\D/g, "").replace(/^972/, "");
      if (digits.length >= 4) filters.push(`customer_phone.ilike.%${digits}%`);
      query = query.or(filters.join(","));
    }
    return query;
  };

  let { data, error, count } = await runListQuery(ADMIN_ORDER_LIST_SELECT);
  if (error && isMissingAdminSeenColumn(error)) {
    ({ data, error, count } = await runListQuery(ADMIN_ORDER_LIST_SELECT_LEGACY));
  }
  if (error) throw new Error(error.message);

  let orderRows = ((data ?? []) as unknown) as Array<OrderRow & { order_items?: { id: number }[] }>;

  // If search looks like email/name, also find matching users and re-query
  if (search && search.includes("@")) {
    const { data: profiles } = await admin
      .from("profiles")
      .select("id")
      .ilike("email", `%${search.replace(/[%_,]/g, "")}%`);
    const userIds = (profiles ?? []).map((p) => p.id);
    if (userIds.length) {
      let emailQuery = admin
        .from("orders")
        .select(ADMIN_ORDER_LIST_SELECT, { count: "exact" })
        .in("user_id", userIds)
        .order("created_at", { ascending: false })
        .range(from, to);
      if (options.status && isOrderStatus(options.status)) {
        emailQuery = emailQuery.eq("status", options.status);
      }
      let emailRes = await emailQuery;
      if (emailRes.error && isMissingAdminSeenColumn(emailRes.error)) {
        let legacyEmailQuery = admin
          .from("orders")
          .select(ADMIN_ORDER_LIST_SELECT_LEGACY, { count: "exact" })
          .in("user_id", userIds)
          .order("created_at", { ascending: false })
          .range(from, to);
        if (options.status && isOrderStatus(options.status)) {
          legacyEmailQuery = legacyEmailQuery.eq("status", options.status);
        }
        emailRes = (await legacyEmailQuery) as typeof emailRes;
      }
      if (!emailRes.error && emailRes.data) {
        orderRows = emailRes.data as Array<OrderRow & { order_items?: { id: number }[] }>;
        const profilesMap = await loadProfilesMap(orderRows.map((o) => o.user_id));
        return {
          orders: orderRows.map((row) =>
            mapOrderRow(row, profileFor(profilesMap, row.user_id), row.order_items?.length ?? 0),
          ),
          total: emailRes.count ?? orderRows.length,
        };
      }
    }
  }

  const profilesMap = await loadProfilesMap(orderRows.map((o) => o.user_id));

  return {
    orders: orderRows.map((row) =>
      mapOrderRow(row, profileFor(profilesMap, row.user_id), row.order_items?.length ?? 0),
    ),
    total: count ?? orderRows.length,
  };
}

type ProfileSummary = { email: string; display_name: string | null; phone: string | null };

function profileFor(map: Map<string, ProfileSummary>, userId: string | null): ProfileSummary | null {
  return userId ? map.get(userId) ?? null : null;
}

async function loadProfilesMap(orderUserIds: Array<string | null>) {
  const map = new Map<string, ProfileSummary>();
  const userIds = [...new Set(orderUserIds.filter((id): id is string => Boolean(id)))];
  if (!userIds.length) return map;
  const admin = createServiceClient();
  const { data, error } = await admin
    .from("profiles")
    .select("id,email,display_name,phone")
    .in("id", userIds);
  if (error) throw new Error(error.message);
  for (const row of data ?? []) {
    map.set(row.id, {
      email: row.email,
      display_name: row.display_name,
      phone: row.phone ?? null,
    });
  }
  return map;
}

export async function getAdminOrder(id: string): Promise<AdminOrderDetail | null> {
  const admin = createServiceClient();
  let { data, error } = await admin
    .from("orders")
    .select(
      "id,user_id,customer_name,order_ref,status,currency_code,currency_symbol,subtotal,discount_percent,discount_amount,whatsapp_url,customer_phone,admin_notes,tracking_code,shipping_method,shipping_amount,card_last4,grow_transaction_id,paid_at,assignee,created_at,updated_at,admin_seen_at,order_items(*)",
    )
    .eq("id", id)
    .maybeSingle();

  if (error && isMissingAdminSeenColumn(error)) {
    const fallback = await admin
      .from("orders")
      .select(
        "id,user_id,customer_name,order_ref,status,currency_code,currency_symbol,subtotal,discount_percent,discount_amount,whatsapp_url,customer_phone,admin_notes,tracking_code,shipping_method,shipping_amount,card_last4,grow_transaction_id,paid_at,assignee,created_at,updated_at,order_items(*)",
      )
      .eq("id", id)
      .maybeSingle();
    data = fallback.data as typeof data;
    error = fallback.error;
  }

  if (error) throw new Error(error.message);
  if (!data) return null;

  const row = data as OrderRow & { order_items?: OrderItemRow[] };
  const profilesMap = await loadProfilesMap([row.user_id]);
  const profile = profileFor(profilesMap, row.user_id);
  const items = (row.order_items ?? []).map(mapOrderItem);
  const base = mapOrderRow(row, profile, items.length);
  const customerPhone = (row.customer_phone?.trim() || profile?.phone?.trim() || null) as string | null;
  const customerChatUrl = buildAdminCustomerChatUrl({
    phone: customerPhone,
    orderRef: row.order_ref,
    itemTitles: items.map((item) => item.productTitle),
    customerName: base.customerName,
  });

  return {
    ...base,
    whatsappUrl: row.whatsapp_url ?? null,
    customerPhone,
    customerChatUrl,
    adminNotes: row.admin_notes ?? null,
    trackingCode: row.tracking_code ?? null,
    shippingMethod: row.shipping_method ?? null,
    shippingAmount: Number(row.shipping_amount ?? 0),
    cardLast4: row.card_last4 ?? null,
    growTransactionId: row.grow_transaction_id ?? null,
    paidAt: row.paid_at ?? null,
    assignee: row.assignee ?? null,
    items,
  };
}

export async function countUnseenAdminOrders(): Promise<number> {
  const admin = createServiceClient();
  const { count, error } = await admin
    .from("orders")
    .select("id", { count: "exact", head: true })
    .is("admin_seen_at", null);
  if (error) {
    const probe = await admin.from("orders").select("admin_seen_at").limit(1);
    if (isMissingAdminSeenColumn(error) || isMissingAdminSeenColumn(probe.error)) return 0;
    throw new Error(error.message || probe.error?.message || "Failed to count new orders");
  }
  return count ?? 0;
}

export async function markAdminOrderSeen(id: string): Promise<boolean> {
  const admin = createServiceClient();
  const { data, error } = await admin
    .from("orders")
    .update({ admin_seen_at: new Date().toISOString() })
    .eq("id", id)
    .is("admin_seen_at", null)
    .select("id")
    .maybeSingle();
  if (error && isMissingAdminSeenColumn(error)) return true;
  if (error) throw new Error(error.message);
  if (data) return true;

  const existing = await admin.from("orders").select("id").eq("id", id).maybeSingle();
  if (existing.error) throw new Error(existing.error.message);
  return Boolean(existing.data);
}

export async function updateAdminOrderStatus(
  id: string,
  status: OrderStatus,
): Promise<AdminOrderDetail | null> {
  if (!isOrderStatus(status)) {
    throw new Error("Invalid status");
  }
  const admin = createServiceClient();
  const { error } = await admin.from("orders").update({ status }).eq("id", id);
  if (error) throw new Error(error.message);
  return getAdminOrder(id);
}

export async function getCommerceSummary(daysInput = 7): Promise<CommerceSummary> {
  const days = [7, 30, 90].includes(daysInput) ? daysInput : 7;
  const admin = createServiceClient();
  const since = new Date();
  since.setUTCHours(0, 0, 0, 0);
  since.setUTCDate(since.getUTCDate() - (days - 1));
  const sinceIso = since.toISOString();

  const { data: orders, error } = await admin
    .from("orders")
    .select(
      "id,status,subtotal,shipping_amount,currency_symbol,created_at,order_items(product_id,product_title,product_slug,quantity,unit_price)",
    )
    .gte("created_at", sinceIso)
    .order("created_at", { ascending: true });

  if (error) throw new Error(error.message);

  type SummaryOrder = {
    id: string;
    status: string;
    subtotal: number | string;
    shipping_amount?: number | string | null;
    currency_symbol: string;
    created_at: string;
    order_items?: Array<{
      product_id: number | null;
      product_title: string;
      product_slug: string;
      quantity: number;
      unit_price: number | string;
    }>;
  };

  const rows = (orders ?? []) as SummaryOrder[];
  const byStatus = Object.fromEntries(
    ORDER_STATUSES.map((status) => [status, 0]),
  ) as Record<OrderStatus, number>;

  let revenueSum = 0;
  let paidOrdersCount = 0;
  const dailyMap = new Map<string, { count: number; revenue: number }>();
  const productMap = new Map<
    string,
    {
      productId: number | null;
      productTitle: string;
      productSlug: string;
      quantity: number;
      subtotal: number;
    }
  >();

  for (let i = 0; i < days; i++) {
    const d = new Date(since);
    d.setUTCDate(since.getUTCDate() + i);
    dailyMap.set(d.toISOString().slice(0, 10), { count: 0, revenue: 0 });
  }

  let currencySymbol = "₪";

  for (const order of rows) {
    const status = isOrderStatus(order.status) ? order.status : "pending_payment";
    byStatus[status] += 1;
    const subtotal = Number(order.subtotal) || 0;
    const shippingAmount = Number(order.shipping_amount ?? 0) || 0;
    const paidTotal = subtotal + shippingAmount;
    currencySymbol = order.currency_symbol || currencySymbol;
    const day = order.created_at.slice(0, 10);
    const bucket = dailyMap.get(day) ?? { count: 0, revenue: 0 };
    bucket.count += 1;
    if (status === "paid") {
      paidOrdersCount += 1;
      revenueSum += paidTotal;
      bucket.revenue += paidTotal;

      for (const item of order.order_items ?? []) {
        const key = String(item.product_id ?? item.product_slug);
        const current = productMap.get(key) ?? {
          productId: item.product_id,
          productTitle: item.product_title,
          productSlug: item.product_slug,
          quantity: 0,
          subtotal: 0,
        };
        current.quantity += Number(item.quantity) || 0;
        current.subtotal += (Number(item.unit_price) || 0) * (Number(item.quantity) || 0);
        productMap.set(key, current);
      }
    }
    dailyMap.set(day, bucket);
  }

  const ordersCount = rows.length;
  const topProducts = [...productMap.values()]
    .sort((a, b) => b.quantity - a.quantity || b.subtotal - a.subtotal)
    .slice(0, 10);

  return {
    days,
    ordersCount,
    paidOrdersCount,
    revenueSum,
    averageOrderRevenue: paidOrdersCount ? revenueSum / paidOrdersCount : 0,
    byStatus,
    dailyOrders: [...dailyMap.entries()].map(([date, value]) => ({
      date,
      count: value.count,
      revenue: value.revenue,
    })),
    topProducts,
    currencySymbol,
  };
}

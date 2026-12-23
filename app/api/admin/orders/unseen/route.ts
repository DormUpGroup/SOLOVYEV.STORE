import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { countUnseenAdminOrders } from "@/lib/admin/commerce";

export async function GET() {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const count = await countUnseenAdminOrders();
    return NextResponse.json({ count });
  } catch (err) {
    console.error("[GET /api/admin/orders/unseen]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to count new orders" },
      { status: 500 },
    );
  }
}

import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { markAdminOrderSeen } from "@/lib/admin/commerce";

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const { id } = await context.params;
    const found = await markAdminOrderSeen(id);
    if (!found) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[POST /api/admin/orders/:id/seen]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to mark order seen" },
      { status: 500 },
    );
  }
}

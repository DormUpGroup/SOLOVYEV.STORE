import type { Metadata } from "next";
import { Suspense } from "react";
import { OrderLookupClient } from "@/components/checkout/OrderLookupClient";

export const metadata: Metadata = {
  title: "Find order",
  robots: { index: false, follow: false },
};

export default function OrderLookupPage() {
  return (
    <Suspense>
      <OrderLookupClient />
    </Suspense>
  );
}

"use client";

import Link from "next/link";
import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Header } from "@/components/layout/Header";
import { CartDrawer } from "@/components/cart/CartDrawer";
import { FaqModal } from "@/components/modals/FaqModal";
import { QuickViewModal } from "@/components/modals/QuickViewModal";
import { SellTradeModal } from "@/components/modals/SellTradeModal";
import {
  MinimalFooter,
  ToastNotification,
} from "@/components/layout/FooterBars";
import { useCart } from "@/components/providers/CartProvider";
import { useI18n } from "@/components/providers/I18nProvider";
import { useAuth } from "@/components/providers/AuthProvider";

function SuccessBody() {
  const params = useSearchParams();
  const { dict } = useI18n();
  const { clearCart } = useCart();
  const copy = dict.checkout;
  const ref = params.get("ref") || "";
  const { user, loading: authLoading } = useAuth();
  const [status, setStatus] = useState<"checking" | "paid" | "pending" | "failed">("checking");
  const [copied, setCopied] = useState(false);
  const cleared = useRef(false);

  useEffect(() => {
    if (!ref) {
      setStatus("pending");
      return;
    }
    let cancelled = false;
    const confirm = async () => {
      for (let attempt = 0; attempt < 8; attempt += 1) {
        const response = await fetch("/api/payments/confirm", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ orderRef: ref }),
        });
        if (cancelled) return;
        if (response.ok) {
          if (!cleared.current) {
            clearCart();
            cleared.current = true;
          }
          setStatus("paid");
          return;
        }
        if (response.status === 409) {
          const data = await response.json().catch(() => ({})) as { error?: string };
          if (cancelled) return;
          if (data.error === "Order cancelled" || data.error === "Payment not approved") {
            setStatus("failed");
            return;
          }
        }
        if (response.status !== 202) break;
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
      if (!cancelled) {
        if (!cleared.current) {
          clearCart();
          cleared.current = true;
        }
        setStatus("pending");
      }
    };
    void confirm().catch(() => {
      if (!cancelled) setStatus("pending");
    });
    return () => {
      cancelled = true;
    };
  }, [clearCart, ref]);

  const copyRef = async () => {
    try {
      await navigator.clipboard.writeText(ref);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const guest = !authLoading && !user;
  const settled = status === "paid" || status === "pending";
  const title = {
    checking: copy.confirming,
    paid: copy.successTitle,
    pending: copy.pendingTitle,
    failed: copy.failedTitle,
  }[status];
  const body = {
    checking: copy.confirmingBody,
    paid: copy.successBody,
    pending: copy.pendingBody,
    failed: copy.failedBody,
  }[status].replace("{ref}", ref || "—");

  return (
    <main className="account-page checkout-page">
      <div className="account-page-header">
        <p className="account-eyebrow">SOLOVYEV STORE</p>
        <h1>{title}</h1>
        <p className="account-muted">{body}</p>
        {status === "failed" ? (
          <div className="checkout-success-actions">
            <Link href="/drops" className="btn-primary">{copy.shop}</Link>
          </div>
        ) : null}
        {settled && ref ? (
          <div className="checkout-ref-box">
            <span>{copy.orderNumber}</span>
            <strong>{ref}</strong>
            <button type="button" className="btn-secondary" onClick={() => void copyRef()}>
              {copied ? copy.copied : copy.copyRef}
            </button>
          </div>
        ) : null}
        {settled && guest ? (
          <p className="account-muted">{copy.guestSaveRef}</p>
        ) : null}
        {settled && !authLoading ? (
          <div className="checkout-success-actions">
            {guest ? (
              <Link href={`/order?ref=${encodeURIComponent(ref)}`} className="btn-primary">{copy.findOrder}</Link>
            ) : (
              <Link href="/account" className="btn-primary">{copy.viewOrders}</Link>
            )}
          </div>
        ) : null}
      </div>
    </main>
  );
}

export default function CheckoutSuccessPage() {
  return (
    <>
      <Header />
      <Suspense>
        <SuccessBody />
      </Suspense>
      <MinimalFooter />
      <CartDrawer />
      <QuickViewModal />
      <FaqModal />
      <SellTradeModal />
      <ToastNotification />
    </>
  );
}

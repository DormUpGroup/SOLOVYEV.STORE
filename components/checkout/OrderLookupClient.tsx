"use client";

import Image from "next/image";
import Link from "next/link";
import { FormEvent, useState } from "react";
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
import { useI18n } from "@/components/providers/I18nProvider";
import { formatPrice } from "@/lib/products";
import { productImageSrc } from "@/lib/product-image";

type LookupOrder = {
  orderRef: string;
  status: string;
  createdAt: string;
  currencySymbol: string;
  subtotal: number;
  discountAmount: number;
  shippingMethod: string | null;
  shippingAmount: number;
  total: number;
  trackingCode: string | null;
  items: Array<{
    id: number;
    title: string;
    slug: string;
    image: string;
    size: string;
    quantity: number;
    unitPrice: number;
  }>;
};

export function OrderLookupClient() {
  const params = useSearchParams();
  const { dict } = useI18n();
  const copy = dict.orderLookup;
  const checkoutCopy = dict.checkout;
  const [orderRef, setOrderRef] = useState(params.get("ref") ?? "");
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [order, setOrder] = useState<LookupOrder | null>(null);

  const shippingLabel = (method: string | null) =>
    method === "pickup"
      ? checkoutCopy.pickup
      : method === "locker"
        ? checkoutCopy.locker
        : method === "courier"
          ? checkoutCopy.courier
          : "—";

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/orders/lookup", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ orderRef, phone }),
      });
      const data = await response.json().catch(() => ({})) as { order?: LookupOrder };
      if (response.status === 429) {
        setError(copy.tooMany);
      } else if (!response.ok || !data.order) {
        setError(copy.notFound);
      } else {
        setOrder(data.order);
      }
    } catch {
      setError(copy.notFound);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Header />
      <main className="account-page checkout-page">
        <div className="account-page-header">
          <p className="account-eyebrow">SOLOVYEV STORE</p>
          <h1>{copy.title}</h1>
          {!order ? <p className="account-muted">{copy.hint}</p> : null}
        </div>

        {order ? (
          <section className="account-card order-lookup-result">
            <div className="account-order-head">
              <div>
                <strong>{order.orderRef}</strong>
                <p>{new Date(order.createdAt).toLocaleDateString()}</p>
              </div>
              <span className="account-status">
                {copy.statuses[order.status as keyof typeof copy.statuses] ?? order.status.replace("_", " ")}
              </span>
            </div>
            <ul className="checkout-items">
              {order.items.map((item) => {
                const src = productImageSrc(item.image);
                return (
                  <li key={item.id}>
                    {src ? (
                      <Image src={src} alt={item.title} width={72} height={72} />
                    ) : (
                      <span className="account-order-thumb-empty" aria-hidden="true" />
                    )}
                    <div className="checkout-item-meta">
                      <Link href={`/product/${item.slug}`}><strong>{item.title}</strong></Link>
                      <span>{item.size || dict.cart.oneSize} × {item.quantity}</span>
                    </div>
                    <b>{formatPrice(item.unitPrice * item.quantity, order.currencySymbol)}</b>
                  </li>
                );
              })}
            </ul>
            <div className="order-lookup-meta">
              <p><span>{copy.shipping}:</span> {shippingLabel(order.shippingMethod)}</p>
              {order.trackingCode ? (
                <p><span>{copy.tracking}:</span> {order.trackingCode}</p>
              ) : null}
            </div>
            <div className="checkout-totals">
              {order.discountAmount > 0 ? (
                <p className="checkout-line">
                  <span>{dict.cart.firstOrderDiscount}</span>
                  <b>-{formatPrice(order.discountAmount, order.currencySymbol)}</b>
                </p>
              ) : null}
              <p className="checkout-line">
                <span>{checkoutCopy.shipping}</span>
                <b>
                  {order.shippingAmount === 0
                    ? checkoutCopy.free
                    : formatPrice(order.shippingAmount, order.currencySymbol)}
                </b>
              </p>
              <p className="checkout-total">
                <span>{copy.total}</span>
                <b>{formatPrice(order.total, order.currencySymbol)}</b>
              </p>
            </div>
            <div className="checkout-success-actions">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => {
                  setOrder(null);
                  setError("");
                }}
              >
                {copy.searchAgain}
              </button>
            </div>
          </section>
        ) : (
          <section className="account-card">
            <form className="account-form order-lookup-form" onSubmit={(event) => void submit(event)}>
              <label>
                {copy.refLabel}
                <input
                  type="text"
                  autoComplete="off"
                  placeholder={copy.refPlaceholder}
                  value={orderRef}
                  disabled={busy}
                  required
                  onChange={(event) => setOrderRef(event.target.value)}
                />
              </label>
              <label>
                {copy.phoneLabel}
                <input
                  type="tel"
                  autoComplete="tel"
                  inputMode="tel"
                  placeholder={dict.account.phonePlaceholder}
                  value={phone}
                  disabled={busy}
                  required
                  onChange={(event) => setPhone(event.target.value)}
                />
              </label>
              <button type="submit" className="btn-primary" disabled={busy}>
                {busy ? copy.searching : copy.submit}
              </button>
            </form>
            {error ? <p className="account-error" role="alert">{error}</p> : null}
          </section>
        )}
      </main>
      <MinimalFooter />
      <CartDrawer />
      <QuickViewModal />
      <FaqModal />
      <SellTradeModal />
      <ToastNotification />
    </>
  );
}

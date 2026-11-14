"use client";

import { useMemo, useState } from "react";
import {
  normalizeGlobalDiscountPercent,
  productsWithOwnDiscount,
  productsZeroedByGlobalDiscount,
} from "@/lib/global-discount";
import { normalizeStoreConfig } from "@/lib/store-config";
import type { Product, StoreConfig } from "@/lib/types";

type Step = "apply-1" | "apply-2" | "apply-3" | "remove-1" | "remove-2";

interface GlobalDiscountBarProps {
  config: StoreConfig | null;
  products: Product[];
  selectedIds: number[];
  onSaved: (config: StoreConfig, productIds: number[]) => void;
}

export function GlobalDiscountBar({
  config,
  products,
  selectedIds,
  onSaved,
}: GlobalDiscountBarProps) {
  const current = normalizeGlobalDiscountPercent(config?.globalDiscountPercent);
  const [draft, setDraft] = useState("");
  const [typed, setTyped] = useState("");
  const [pending, setPending] = useState(0);
  const [step, setStep] = useState<Step | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const selectedProducts = useMemo(
    () => products.filter((product) => selectedIds.includes(product.id)),
    [products, selectedIds],
  );
  const ownDiscount = useMemo(
    () => productsWithOwnDiscount(selectedProducts),
    [selectedProducts],
  );
  const zeroed = useMemo(
    () => (pending > 0 ? productsZeroedByGlobalDiscount(selectedProducts, pending) : []),
    [selectedProducts, pending],
  );

  const close = () => {
    if (busy) return;
    setStep(null);
    setTyped("");
    setError("");
  };

  const startApply = () => {
    const percent = normalizeGlobalDiscountPercent(draft);
    if (!config) {
      setError("Store settings are still loading.");
      return;
    }
    if (!draft.trim() || percent < 1 || String(percent) !== draft.trim()) {
      setError("Enter a whole percent from 1 to 100.");
      return;
    }
    if (selectedIds.length === 0) {
      setError("Select the products this discount should apply to.");
      return;
    }
    setError("");
    setPending(percent);
    setTyped("");
    setStep("apply-1");
  };

  const startRemove = () => {
    if (!config || current <= 0) return;
    setError("");
    setStep("remove-1");
  };

  const save = async (percent: number) => {
    if (!config) return;
    setBusy(true);
    setError("");
    try {
      const productIds = percent > 0 ? selectedIds : [];
      const res = await fetch("/api/admin/store-discount", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ percent, productIds }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        config?: StoreConfig;
      };
      if (!res.ok) throw new Error(json.error || "Could not save the discount");
      onSaved(normalizeStoreConfig(json.config ?? { ...config, globalDiscountPercent: percent }), productIds);
      setDraft("");
      setTyped("");
      setStep(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save the discount");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="admin-card flex flex-wrap items-end gap-3 px-4 py-3">
        <div className="min-w-[12rem] flex-1">
          <p className="text-sm font-semibold">Store discount</p>
          <p className="mt-0.5 text-xs text-admin-muted">
            {current > 0
              ? `${current}% is on for ${products.filter((product) => product.storeDiscount).length} selected products.`
              : "Off right now."}{" "}
            Tick products below. Their own discounts stay and are added to this one. {selectedIds.length} selected.
          </p>
        </div>
        <label className="block w-28">
          <span className="text-xs font-medium text-admin-muted">Percent</span>
          <input
            type="number"
            min={1}
            max={100}
            step={1}
            inputMode="numeric"
            className="admin-input mt-1"
            value={draft}
            placeholder={current > 0 ? String(current) : "10"}
            onChange={(event) => {
              setDraft(event.target.value);
              setError("");
            }}
          />
        </label>
        <button type="button" className="admin-btn admin-btn-primary" onClick={startApply} disabled={busy}>
          Apply
        </button>
        <button
          type="button"
          className="admin-btn admin-btn-danger"
          onClick={startRemove}
          disabled={busy || current <= 0}
        >
          Remove
        </button>
        {error && !step ? <p className="w-full text-sm text-admin-danger">{error}</p> : null}
      </div>

      {step ? (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 p-4">
          <div
            role="dialog"
            aria-modal="true"
            className="admin-card w-full max-w-lg p-5 text-admin-text"
          >
            {step === "apply-1" ? (
              <>
                <h2 className="text-base font-semibold">Discounts will stack</h2>
                <div className="mt-3 space-y-2 text-sm text-admin-muted">
                  <p>
                    {pending}% is added only to the {selectedIds.length} selected products, on top of
                    each product&apos;s own discount, and is taken off the original price. Product
                    discounts are not deleted. Other products stay at their saved price.
                  </p>
                  <p>
                    Example: an item was ₪1000 and is now ₪800 (20% off). A 10% store discount
                    means the customer pays ₪700, which is 30% off 1000.
                  </p>
                  <p>
                    The 15% first-order discount still applies on top at checkout, only for a new
                    customer.
                  </p>
                  <p>The new price is used on the site, in the cart, at checkout, and on the card payment.</p>
                </div>
                <div className="mt-5 flex justify-end gap-2">
                  <button type="button" className="admin-btn" onClick={close}>
                    Cancel
                  </button>
                  <button type="button" className="admin-btn admin-btn-primary" onClick={() => setStep("apply-2")}>
                    Continue
                  </button>
                </div>
              </>
            ) : null}

            {step === "apply-2" ? (
              <>
                <h2 className="text-base font-semibold">Check the products</h2>
                <div className="mt-3 space-y-2 text-sm text-admin-muted">
                  <p>
                    {selectedIds.length} selected. {ownDiscount.length}{" "}
                    {ownDiscount.length === 1 ? "of them already has" : "of them already have"}{" "}
                    their own discount. It will be added to {pending}%.
                  </p>
                  {zeroed.length > 0 ? (
                    <p className="text-admin-danger">
                      Price becomes ₪0 for {zeroed.length}:{" "}
                      {zeroed
                        .slice(0, 8)
                        .map((product) => product.title)
                        .join(", ")}
                      {zeroed.length > 8 ? `, and ${zeroed.length - 8} more` : ""}.
                    </p>
                  ) : (
                    <p>No product becomes free.</p>
                  )}
                </div>
                <div className="mt-5 flex justify-end gap-2">
                  <button type="button" className="admin-btn" onClick={() => setStep("apply-1")}>
                    Back
                  </button>
                  <button type="button" className="admin-btn admin-btn-primary" onClick={() => setStep("apply-3")}>
                    Continue
                  </button>
                </div>
              </>
            ) : null}

            {step === "apply-3" ? (
              <>
                <h2 className="text-base font-semibold">Confirm the percent</h2>
                <p className="mt-3 text-sm text-admin-muted">
                  Type {pending} again. The discount is not saved until you do.
                </p>
                <input
                  type="text"
                  inputMode="numeric"
                  className="admin-input mt-3"
                  value={typed}
                  autoFocus
                  onChange={(event) => setTyped(event.target.value)}
                />
                {error ? <p className="mt-2 text-sm text-admin-danger">{error}</p> : null}
                <div className="mt-5 flex justify-end gap-2">
                  <button type="button" className="admin-btn" onClick={close} disabled={busy}>
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="admin-btn admin-btn-primary"
                    disabled={busy || typed.trim() !== String(pending)}
                    onClick={() => void save(pending)}
                  >
                    {busy ? "Saving…" : `Apply ${pending}%`}
                  </button>
                </div>
              </>
            ) : null}

            {step === "remove-1" ? (
              <>
                <h2 className="text-base font-semibold">Remove the store discount</h2>
                <div className="mt-3 space-y-2 text-sm text-admin-muted">
                  <p>
                    The {current}% store discount will be turned off. Each product goes back to
                    its saved price.
                  </p>
                  <p>Product discounts stay. Checkout and card payment go back to those prices too.</p>
                </div>
                <div className="mt-5 flex justify-end gap-2">
                  <button type="button" className="admin-btn" onClick={close}>
                    Cancel
                  </button>
                  <button type="button" className="admin-btn admin-btn-primary" onClick={() => setStep("remove-2")}>
                    Continue
                  </button>
                </div>
              </>
            ) : null}

            {step === "remove-2" ? (
              <>
                <h2 className="text-base font-semibold">Confirm removal</h2>
                <p className="mt-3 text-sm text-admin-muted">
                  Remove the store discount from the whole shop? Saved product prices will not change.
                </p>
                {error ? <p className="mt-2 text-sm text-admin-danger">{error}</p> : null}
                <div className="mt-5 flex justify-end gap-2">
                  <button type="button" className="admin-btn" onClick={() => setStep("remove-1")} disabled={busy}>
                    Back
                  </button>
                  <button
                    type="button"
                    className="admin-btn admin-btn-danger"
                    disabled={busy}
                    onClick={() => void save(0)}
                  >
                    {busy ? "Removing…" : "Remove store discount"}
                  </button>
                </div>
              </>
            ) : null}
          </div>
        </div>
      ) : null}
    </>
  );
}

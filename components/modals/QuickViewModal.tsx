"use client";

import { useEffect, useMemo, useState } from "react";
import Image from "next/image";
import {
  formatPrice,
  formatPriceOrDm,
  formatProductBrand,
  isProductUnavailable,
} from "@/lib/products";
import { useStore } from "@/components/providers/StoreProvider";
import { trackBeginCheckout, trackViewItem } from "@/lib/analytics";
import { useCart } from "@/components/providers/CartProvider";
import { useUI } from "@/components/providers/UIProvider";
import { useI18n } from "@/components/providers/I18nProvider";
import { useAuth } from "@/components/providers/AuthProvider";
import { checkoutLoginHref } from "@/lib/customer-auth";
import { ProductImageLoupe } from "@/components/ui/ProductImageLoupe";
import { FavoriteButton } from "@/components/catalog/FavoriteButton";
import { GuestDiscountLink } from "@/components/promo/GuestDiscountLink";
import type { ProductStatus } from "@/lib/types";
import { productImageCropStyle } from "@/lib/image-crop";
import { compareAtPrice, stackedUnitPrice, storeDiscountPercentFor } from "@/lib/global-discount";

export function QuickViewModal() {
  const { config } = useStore();
  const { activeModal, selectedProduct, closeAll } = useUI();
  const { addToCart } = useCart();
  const { dict } = useI18n();
  const { user } = useAuth();
  const { product, sellTrade } = dict;
  const [selectedSize, setSelectedSize] = useState<string | null>(null);
  const [activeImg, setActiveImg] = useState<string>("");

  const galleryImages = useMemo(() => {
    if (!selectedProduct) return [];
    const fromImages = (selectedProduct.images ?? []).map((i) => i.imageUrl).filter(Boolean);
    if (fromImages.length > 0) return fromImages;
    return selectedProduct.img ? [selectedProduct.img] : [];
  }, [selectedProduct]);

  const statusLabels: Record<ProductStatus, string> = {
    available: "",
    new_drop: product.statusNewDrop,
    reserved: product.statusReserved,
    sold: product.statusSold,
    draft: product.statusDraft,
    made_to_order: product.statusMadeToOrder,
    brand_new: product.statusBrandNew,
  };

  useEffect(() => {
    setSelectedSize(null);
    if (selectedProduct && activeModal === "quickView") {
      setActiveImg(selectedProduct.img || selectedProduct.images?.[0]?.imageUrl || "");
      trackViewItem({
        ...selectedProduct,
        price: stackedUnitPrice(
          selectedProduct.price,
          selectedProduct.originalPrice,
          storeDiscountPercentFor(selectedProduct.storeDiscount, config.globalDiscountPercent),
        ),
      });
    }
  }, [selectedProduct, activeModal, config.globalDiscountPercent]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeAll();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [closeAll]);

  if (activeModal !== "quickView" || !selectedProduct) return null;

  const unavailable = isProductUnavailable(selectedProduct);
  const storePercent = storeDiscountPercentFor(
    selectedProduct.storeDiscount,
    config.globalDiscountPercent,
  );
  const salePrice = stackedUnitPrice(
    selectedProduct.price,
    selectedProduct.originalPrice,
    storePercent,
  );
  const wasPrice = compareAtPrice(
    selectedProduct.price,
    selectedProduct.originalPrice,
    storePercent,
  );
  const statusLabel = statusLabels[selectedProduct.status];
  const activeImage =
    selectedProduct.images?.find(
      (image) => image.imageUrl === (activeImg || selectedProduct.img),
    ) ?? selectedProduct.images?.[0];

  const handleBuyNow = () => {
    if (unavailable) return;
    if (!addToCart(selectedProduct.id, selectedSize || "")) return;
    trackBeginCheckout(selectedProduct.price > 0 ? salePrice : selectedProduct.price, 1);
    window.location.href = user ? "/checkout" : checkoutLoginHref("/checkout");
  };

  return (
    <div className="modal open" id="quick-view-modal" role="dialog" aria-modal="true">
      <div className="modal-backdrop" onClick={closeAll} aria-hidden="true" />
      <div className="modal-content quick-view-modal-content">
        <div className="quick-view-close-bar">
          <button
            type="button"
            className="close-modal-btn quick-view-close-btn"
            onClick={closeAll}
            aria-label={sellTrade.close}
          >
            ×
          </button>
        </div>
        <div className="modal-grid">
          <div className="modal-image">
            <ProductImageLoupe
              src={activeImg || selectedProduct.img}
              alt={selectedProduct.title}
              sizes="(max-width: 768px) 100vw, 580px"
              className="modal-img-loupe"
              lensSize={160}
              priority
              quality={75}
              objectPosition={activeImage?.objectPosition}
              cropZoom={activeImage?.cropZoom}
              cropMode={activeImage?.cropMode}
            />
            {galleryImages.length > 1 && (
              <div className="modal-thumbnails">
                {galleryImages.map((url, idx) => {
                  const image = selectedProduct.images?.find(
                    (item) => item.imageUrl === url,
                  );
                  return (
                    <button
                      key={url + idx}
                      type="button"
                      className={`modal-thumb-btn${activeImg === url ? " active" : ""}`}
                      onClick={() => setActiveImg(url)}
                      aria-label={product.photoN.replace("{n}", String(idx + 1))}
                    >
                      <Image
                        src={url}
                        alt={`${selectedProduct.title} ${idx + 1}`}
                        fill
                        sizes="64px"
                        quality={55}
                        loading="lazy"
                        unoptimized
                        style={productImageCropStyle(
                          image?.objectPosition,
                          image?.cropZoom,
                          image?.cropMode,
                        )}
                      />
                    </button>
                  );
                })}
              </div>
            )}
          </div>
          <div className="modal-details">
            <span
              className={`modal-badge ${unavailable ? "sold-out" : ""} ${statusLabel ? `status-${selectedProduct.status}` : ""}`}
              id="modal-product-badge"
            >
              {statusLabel || (selectedProduct.badge || "hot").toUpperCase()}
            </span>
            <h2 id="modal-product-title">{selectedProduct.title}</h2>
            <div className="modal-price-row">
              <p className="modal-price" id="modal-product-price">
                {selectedProduct.price > 0
                  ? formatPrice(salePrice, config.currency.symbol)
                  : formatPriceOrDm(selectedProduct.price, config.currency.symbol)}
                {wasPrice ? (
                  <span className="original-price">
                    {formatPrice(wasPrice, config.currency.symbol)}
                  </span>
                ) : null}
              </p>
              <GuestDiscountLink
                price={selectedProduct.price > 0 ? salePrice : selectedProduct.price}
                symbol={config.currency.symbol}
              />
              {storePercent > 0 && selectedProduct.price > 0 ? (
                <span className="product-category">
                  {dict.storeDiscount.included.replace("{percent}", String(storePercent))}
                </span>
              ) : null}
              <FavoriteButton productId={selectedProduct.id} variant="inline" />
            </div>

            <div className="product-specs">
              <div className="spec-row">
                <span className="spec-label">{product.condition}</span>
                <span className="spec-val" id="modal-product-condition">
                  {selectedProduct.condition}
                </span>
              </div>
              <div className="spec-row">
                <span className="spec-label">{product.brand}</span>
                <span className="spec-val" id="modal-product-brand">
                  {formatProductBrand(selectedProduct)}
                </span>
              </div>
            </div>

            <div className="size-selection-area">
              <h4>{product.selectSize}:</h4>
              <div className="size-options" id="modal-size-options">
              {unavailable ? (
                <button type="button" className="size-pill disabled" disabled>
                  {product.outOfStock}
                </button>
              ) : selectedProduct.sizes.length === 0 ? (
                <span className="size-pill disabled">{product.contactForSize}</span>
              ) : (
                selectedProduct.sizes.map((size) => (
                  <button
                    key={size}
                    type="button"
                    className={`size-pill ${selectedSize === size ? "active" : ""}`}
                    onClick={() => setSelectedSize(size)}
                  >
                    {size}
                  </button>
                ))
              )}
              </div>
            </div>

            <div className="modal-actions">
              <button
                type="button"
                className="btn-primary"
                id="add-to-cart-btn"
                disabled={unavailable}
                onClick={() => {
                  if (addToCart(selectedProduct.id, selectedSize || "")) {
                    closeAll();
                  }
                }}
              >
                {product.addToCart}
              </button>
              <button
                type="button"
                className={`btn-secondary ${unavailable ? "disabled" : ""}`}
                id="buy-now-btn"
                disabled={unavailable}
                onClick={handleBuyNow}
              >
                {product.buyNow}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

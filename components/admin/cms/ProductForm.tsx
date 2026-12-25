"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { Product, ProductCategory, ProductStatus, StoreConfig } from "@/lib/types";
import { CLOTHING_TYPES, type ClothingType } from "@/lib/clothing-types";
import { slugify } from "@/lib/slug";
import { normalizeGlobalDiscountPercent, stackedUnitPrice, storeDiscountPercentFor } from "@/lib/global-discount";
import {
  isScheduledPublication,
  PUBLICATION_TIME_ZONE_LABEL,
  toLocalPublicationInput,
} from "@/lib/product-publication";
import { getProductBrands, normalizeBrandList } from "@/lib/product-brands";
import {
  getBrandLogoPath,
  hasKnownBrandLogo,
  resolveBrandSlug,
  type BrandLogoMap,
} from "@/lib/products";
import { fetchAdminBrandLogos } from "@/lib/admin-brand-logo-upload-client";
import { ImageManager, type TempImage } from "./ImageManager";
import { ProductPreview } from "./ProductPreview";
import { BrandLogoUpload } from "./BrandLogoUpload";

const STATUSES: ProductStatus[] = [
  "available",
  "reserved",
  "sold",
  "draft",
];
const CATEGORIES: ProductCategory[] = ["sneakers", "clothing", "accessories"];
const CLOTHING_TYPE_LABELS: Record<ClothingType, string> = {
  pants: "Pants",
  shorts: "Shorts",
  tshirts: "T-shirts",
  sweaters: "Hoodies / sweaters",
  jackets: "Jackets",
};

export type FormProduct = Product & { slug: string };
export type PublicationEdit = { mode: "now" | "schedule"; localTime: string };

interface ProductFormProps {
  product: FormProduct;
  config: StoreConfig | null;
  images: TempImage[];
  availableBrands?: string[];
  onBrandLogoUploaded?: (slug: string, logoUrl: string) => void;
  slugError?: string;
  isBusy: boolean;
  onChange: (product: FormProduct) => void;
  publicationEdit: PublicationEdit | null;
  onPublicationChange: (edit: PublicationEdit) => void;
  onImagesChange: (images: TempImage[]) => void;
  onSave: () => void;
  onCancel: () => void;
  onRefreshProduct?: () => Promise<void>;
}

function BrandPicker({
  selected,
  options,
  onChange,
}: {
  selected: string[];
  options: string[];
  onChange: (brands: string[]) => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const selectedKeys = useMemo(
    () => new Set(selected.map((brand) => brand.toLowerCase())),
    [selected],
  );
  const visibleOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    return options.filter((brand) => !q || brand.toLowerCase().includes(q));
  }, [options, query]);
  const typedBrand = query.trim();
  const canAddTypedBrand =
    Boolean(typedBrand) &&
    !selectedKeys.has(typedBrand.toLowerCase()) &&
    !options.some((brand) => {
      const name = brand.toLowerCase();
      const typed = typedBrand.toLowerCase();
      return name === typed || name.startsWith(typed);
    });

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => document.removeEventListener("pointerdown", onPointerDown, true);
  }, [open]);

  const applyBrands = (next: string[]) => {
    onChange(normalizeBrandList(next));
  };

  const addBrand = (name: string) => {
    const value = name.trim();
    if (!value) return;
    const existing = options.find((brand) => brand.toLowerCase() === value.toLowerCase());
    applyBrands([...selected, existing ?? value]);
    setQuery("");
    setOpen(true);
  };

  const toggleBrand = (name: string) => {
    const key = name.toLowerCase();
    if (selectedKeys.has(key)) {
      if (selected.length <= 1) return;
      applyBrands(selected.filter((brand) => brand.toLowerCase() !== key));
      return;
    }
    applyBrands([...selected, name]);
    setQuery("");
  };

  return (
    <div className="sm:col-span-2">
      <span className="text-sm font-medium text-admin-muted">Brands</span>
      <p className="mt-1 text-xs text-admin-muted">
        Choose every brand this item belongs to. The first selected brand is the primary one.
      </p>
      {selected.length ? (
        <div className="mt-2 flex flex-wrap gap-2">
          {selected.map((brand, index) => (
            <span
              key={brand}
              className="admin-pill border border-admin-border bg-white/5 text-admin-text"
            >
              {index === 0 ? `${brand} · primary` : brand}
              <button
                type="button"
                className="ml-2 text-admin-muted hover:text-admin-text disabled:opacity-40"
                disabled={selected.length <= 1}
                onClick={() => toggleBrand(brand)}
                aria-label={`Remove ${brand}`}
              >
                ×
              </button>
            </span>
          ))}
        </div>
      ) : (
        <p className="mt-2 text-xs text-admin-danger">Select at least one brand.</p>
      )}
      <div className="relative mt-3" ref={rootRef}>
        {open ? (
          <button
            type="button"
            aria-label="Close brand list"
            className="fixed inset-0 z-10 cursor-default"
            onMouseDown={(event) => {
              event.preventDefault();
              setOpen(false);
            }}
          />
        ) : null}
        <div className="relative z-20 flex gap-2">
          <input
            className="admin-input"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            onClick={() => setOpen(true)}
            onBlur={(event) => {
              if (!rootRef.current?.contains(event.relatedTarget as Node)) {
                setOpen(false);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                setOpen(false);
                return;
              }
              if (e.key === "Enter") {
                e.preventDefault();
                if (typedBrand) {
                  addBrand(typedBrand);
                  return;
                }
                if (visibleOptions.length === 1) {
                  toggleBrand(visibleOptions[0]);
                }
              }
            }}
            placeholder="Type or choose a brand"
            aria-expanded={open}
            aria-haspopup="listbox"
          />
          <button
            type="button"
            className="admin-btn shrink-0 px-4"
            disabled={!typedBrand}
            onClick={() => addBrand(typedBrand)}
          >
            Add
          </button>
        </div>
        {open ? (
          <div
            className="absolute z-20 mt-1 max-h-40 w-full overflow-y-auto rounded-lg border border-admin-border bg-admin-panel p-2 shadow-admin-soft"
            role="listbox"
            onMouseDown={(event) => event.preventDefault()}
          >
            {visibleOptions.length ? (
              <div className="flex flex-wrap gap-2">
                {visibleOptions.map((brand) => {
                  const active = selectedKeys.has(brand.toLowerCase());
                  return (
                    <button
                      key={brand}
                      type="button"
                      className={`admin-pill border ${
                        active
                          ? "border-admin-accent bg-admin-accent/20 text-admin-text"
                          : "border-admin-border bg-white/5 text-admin-muted"
                      }`}
                      onClick={() => toggleBrand(brand)}
                    >
                      {brand}
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="px-1 py-2 text-xs text-admin-muted">No matching brands.</p>
            )}
            {canAddTypedBrand ? (
              <button
                type="button"
                className="mt-2 w-full rounded-lg border border-admin-border px-3 py-2 text-left text-sm text-admin-text hover:bg-white/5"
                onClick={() => addBrand(typedBrand)}
              >
                Add “{typedBrand}”
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function ProductForm({
  product,
  config,
  images,
  availableBrands = [],
  onBrandLogoUploaded,
  slugError,
  isBusy,
  onChange,
  publicationEdit,
  onPublicationChange,
  onImagesChange,
  onSave,
  onCancel,
  onRefreshProduct,
}: ProductFormProps) {
  const isNew = !product.id;
  const globalPercent = storeDiscountPercentFor(
    product.storeDiscount,
    normalizeGlobalDiscountPercent(config?.globalDiscountPercent),
  );
  const customerPrice = stackedUnitPrice(product.price, product.originalPrice, globalPercent);

  const isPublished = product.status !== "draft";
  const savedSchedule = isPublished && isScheduledPublication(product.publishAt);
  const publication = publicationEdit ?? {
    mode: savedSchedule ? "schedule" : "now",
    localTime: savedSchedule ? toLocalPublicationInput(product.publishAt) : "",
  };
  const specialStatus: "none" | "new_drop" | "made_to_order" | "brand_new" =
    product.status === "new_drop" ||
    product.status === "made_to_order" ||
    product.status === "brand_new"
      ? product.status
      : "none";
  const selectedBrands = getProductBrands(product);
  const brandOptions = normalizeBrandList([...availableBrands, ...selectedBrands]);
  const [uploadedLogos, setUploadedLogos] = useState<BrandLogoMap>({});
  const [logosLoaded, setLogosLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchAdminBrandLogos()
      .then((logos) => {
        if (!cancelled) setUploadedLogos(logos);
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setLogosLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const brandsMissingLogo = logosLoaded
    ? selectedBrands.filter((brand) => !hasKnownBrandLogo(brand, uploadedLogos))
    : [];

  const setSpecialStatus = (next: "none" | "new_drop" | "made_to_order" | "brand_new") => {
    if (next === "none") {
      onChange({
        ...product,
        status:
          product.status === "sold" || product.status === "reserved"
            ? product.status
            : isPublished
              ? "available"
              : "draft",
      });
      return;
    }
    onChange({ ...product, status: next });
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_280px]">
      <div className="admin-card space-y-5 p-5">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-semibold">{isNew ? "New product" : `Edit #${product.id}`}</h3>
          <div className="flex gap-2">
            <button type="button" className="admin-btn px-4 py-1.5" onClick={onCancel}>
              Cancel
            </button>
            <button
              type="button"
              disabled={isBusy}
              className="admin-btn admin-btn-primary px-4 py-1.5 disabled:opacity-50"
              onClick={onSave}
            >
              {isBusy ? "Saving…" : "Save"}
            </button>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block sm:col-span-2">
            <span className="text-sm font-medium text-admin-muted">Title</span>
            <input
              className="admin-input mt-1.5"
              value={product.title}
              onChange={(e) => {
                const title = e.target.value;
                onChange({
                  ...product,
                  title,
                  slug: slugify(title),
                });
              }}
            />
          </label>
          <label className="block sm:col-span-2">
            <span className="text-sm font-medium text-admin-muted">Slug (from title)</span>
            <input
              readOnly
              tabIndex={-1}
              className="admin-input mt-1.5 cursor-default text-admin-muted opacity-80"
              value={product.slug}
            />
            {slugError ? <p className="mt-1 text-xs text-admin-danger">{slugError}</p> : null}
          </label>
          <BrandPicker
            selected={selectedBrands}
            options={brandOptions}
            onChange={(brands) =>
              onChange({
                ...product,
                brands,
                brand: brands[0] ?? "",
                brandSecondary: brands[1],
              })
            }
          />
          {brandsMissingLogo.length ? (
            <div className="sm:col-span-2 space-y-3 rounded-lg border border-admin-border p-3">
              <p className="text-sm font-medium text-admin-muted">Brand logo</p>
              <p className="text-xs text-admin-muted">
                This brand has no logo yet. Upload one and it will be trimmed, fitted, and shown on the site.
              </p>
              {brandsMissingLogo.map((brand) => (
                <div key={brand} className="space-y-2">
                  <p className="text-sm text-admin-text">{brand}</p>
                  <BrandLogoUpload
                    brandName={brand}
                    slug={resolveBrandSlug(brand)}
                    compact
                    onUploaded={(slug, logoUrl) => {
                      setUploadedLogos((prev) => ({ ...prev, [slug]: logoUrl }));
                      onBrandLogoUploaded?.(slug, logoUrl);
                    }}
                  />
                </div>
              ))}
            </div>
          ) : logosLoaded &&
            selectedBrands.some((brand) => hasKnownBrandLogo(brand, uploadedLogos)) ? (
            <div className="sm:col-span-2 flex flex-wrap gap-3">
              {selectedBrands
                .filter((brand) => hasKnownBrandLogo(brand, uploadedLogos))
                .map((brand) => (
                  <span
                    key={brand}
                    className="inline-flex h-10 w-[137px] items-center overflow-hidden rounded-md border border-admin-border bg-white px-1"
                    title={brand}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={getBrandLogoPath(brand, uploadedLogos)}
                      alt=""
                      className="h-full w-full object-contain object-left"
                    />
                  </span>
                ))}
            </div>
          ) : null}
          <label className="block">
            <span className="text-sm font-medium text-admin-muted">Category</span>
            <select
              className="admin-input mt-1.5"
              value={product.category}
              onChange={(e) => {
                const category = e.target.value as ProductCategory;
                onChange({
                  ...product,
                  category,
                  clothingType: category === "clothing" ? product.clothingType : undefined,
                });
              }}
            >
              {(config?.categories ?? CATEGORIES.map((id) => ({ id, label: id }))).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
          {product.category === "clothing" ? (
            <label className="block">
              <span className="text-sm font-medium text-admin-muted">Clothing type</span>
              <select
                className="admin-input mt-1.5"
                value={product.clothingType ?? ""}
                onChange={(e) =>
                  onChange({
                    ...product,
                    clothingType: (e.target.value || undefined) as ClothingType | undefined,
                  })
                }
              >
                <option value="">Select type</option>
                {CLOTHING_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {CLOTHING_TYPE_LABELS[type]}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <label className="block">
            <span className="text-sm font-medium text-admin-muted">Price</span>
            <input
              type="number"
              className="admin-input mt-1.5"
              value={product.price}
              onChange={(e) => onChange({ ...product, price: Number(e.target.value) })}
            />
          </label>
          <label className="block">
            <span className="text-sm font-medium text-admin-muted">Original price</span>
            <input
              type="number"
              className="admin-input mt-1.5"
              value={product.originalPrice ?? ""}
              onChange={(e) =>
                onChange({
                  ...product,
                  originalPrice: e.target.value === "" ? undefined : Number(e.target.value) || undefined,
                })
              }
            />
          </label>
          {globalPercent > 0 ? (
            <p className="text-xs text-admin-muted sm:col-span-2">
              Customers pay ₪{product.price > 0 ? customerPrice : "—"}. This product is selected
              for the {globalPercent}% store discount. Price and Original price stay the base price.
            </p>
          ) : null}
          <label className="block">
            <span className="text-sm font-medium text-admin-muted">Status</span>
            <select
              className="admin-input mt-1.5"
              value={
                product.status === "new_drop" ||
                product.status === "made_to_order" ||
                product.status === "brand_new"
                  ? "available"
                  : product.status
              }
              onChange={(e) => onChange({ ...product, status: e.target.value as ProductStatus })}
            >
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s.toUpperCase()}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="text-sm font-medium text-admin-muted">Badge</span>
            <select
              className="admin-input mt-1.5"
              value={product.badge}
              onChange={(e) => onChange({ ...product, badge: e.target.value })}
            >
              {(config?.badges ?? [{ id: "hot", label: "Hot" }]).map((b) => (
                <option key={b.id} value={b.id}>
                  {b.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <label className="block">
          <span className="text-xs text-admin-muted">Sizes (comma-separated)</span>
          <input
            className="admin-input mt-1.5"
            value={product.sizes.join(", ")}
            onChange={(e) =>
              onChange({
                ...product,
                sizes: e.target.value
                  .split(",")
                  .map((s) => s.trim())
                  .filter(Boolean),
              })
            }
          />
        </label>

        <label className="block">
          <span className="text-xs text-admin-muted">Condition</span>
          <input
            className="admin-input mt-1.5"
            value={product.condition}
            onChange={(e) => onChange({ ...product, condition: e.target.value })}
          />
        </label>

        <label className="block">
          <span className="text-xs text-admin-muted">Description</span>
          <textarea
            rows={3}
            className="admin-input mt-1.5"
            value={product.description ?? ""}
            onChange={(e) => onChange({ ...product, description: e.target.value })}
          />
        </label>

        <label className="block">
          <span className="text-xs text-admin-muted">Instagram URL</span>
          <input
            className="admin-input mt-1.5"
            value={product.instagramUrl ?? ""}
            onChange={(e) => onChange({ ...product, instagramUrl: e.target.value })}
          />
        </label>

        <div className="flex flex-wrap gap-3 rounded-xl bg-admin-panel/60 p-4">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={isPublished}
              onChange={(e) =>
                onChange({
                  ...product,
                  status: e.target.checked
                    ? product.status === "draft"
                      ? "available"
                      : product.status
                    : "draft",
                })
              }
            />
            {isPublished && publication.mode === "schedule" ? "Scheduled publication" : "Publish on site"}
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              name="special-status"
              checked={specialStatus === "none"}
              onChange={() => setSpecialStatus("none")}
            />
            Regular catalog
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              name="special-status"
              checked={specialStatus === "new_drop"}
              onChange={() => setSpecialStatus("new_drop")}
            />
            New drop
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              name="special-status"
              checked={specialStatus === "made_to_order"}
              onChange={() => setSpecialStatus("made_to_order")}
            />
            Made to order (shows on /made-to-order page)
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              name="special-status"
              checked={specialStatus === "brand_new"}
              onChange={() => setSpecialStatus("brand_new")}
            />
            Brand new (shows in Shop All and on /brand-new)
          </label>
          {isPublished ? (
            <fieldset disabled={isBusy} className="w-full space-y-2 border-t border-admin-border pt-3">
              <legend className="px-1 text-xs font-medium text-admin-muted">Publication time</legend>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="radio"
                  name="publication-time"
                  checked={publication.mode === "now"}
                  onChange={() => onPublicationChange({ ...publication, mode: "now" })}
                />
                Publish now
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="radio"
                  name="publication-time"
                  checked={publication.mode === "schedule"}
                  onChange={() => onPublicationChange({ ...publication, mode: "schedule" })}
                />
                Schedule
              </label>
              {publication.mode === "schedule" ? (
                <label className="block text-xs text-admin-muted">
                  Date and time ({PUBLICATION_TIME_ZONE_LABEL})
                  <input
                    type="datetime-local"
                    className="admin-input mt-1 max-w-xs"
                    value={publication.localTime}
                    onChange={(e) => onPublicationChange({ mode: "schedule", localTime: e.target.value })}
                  />
                </label>
              ) : null}
            </fieldset>
          ) : null}
        </div>

        <ImageManager
          images={images}
          onChange={onImagesChange}
          onRefreshProduct={onRefreshProduct}
        />
      </div>

      <ProductPreview product={product} images={images} globalDiscountPercent={globalPercent} />
    </div>
  );
}

export function emptyFormProduct(defaultStatus: ProductStatus = "available"): FormProduct {
  return {
    id: 0,
    slug: "",
    title: "",
    category: "sneakers",
    price: 0,
    condition: "10/10 DS",
    brand: "",
    brands: [],
    badge: "hot",
    sizes: [],
    img: "",
    status: defaultStatus,
    source: "admin",
  };
}

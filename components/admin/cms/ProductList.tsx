"use client";

import { Fragment, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical, Plus } from "lucide-react";
import type { Product, ProductCategory } from "@/lib/types";
import { AdminProductImage } from "@/lib/admin-images";
import { stackedUnitPrice, storeDiscountPercentFor } from "@/lib/global-discount";
import { formatPublicationTime, isScheduledPublication } from "@/lib/product-publication";
import { formatProductBrand, getProductBrands, productHasBrand } from "@/lib/product-brands";

const STATUS_LABELS: Record<Product["status"], string> = {
  available: "Available",
  new_drop: "New drop",
  reserved: "Reserved",
  sold: "Sold",
  draft: "Draft",
  made_to_order: "Made to order",
  brand_new: "Brand new",
};

const STATUS_BADGE_CLASS: Record<Product["status"], string> = {
  available: "bg-admin-success/15 text-admin-success",
  new_drop: "bg-admin-accent/15 text-[#64b5ff]",
  reserved: "bg-admin-warning/15 text-[#ffe066]",
  sold: "bg-admin-danger/15 text-[#ff6961]",
  draft: "bg-white/8 text-admin-muted",
  made_to_order: "bg-sky-400/15 text-sky-300",
  brand_new: "bg-emerald-400/15 text-emerald-300",
};

interface ProductListProps {
  products: Product[];
  highlightedId: number | null;
  onEdit: (product: Product) => void;
  onDelete: (id: number) => void;
  onReorder: (ids: number[]) => void;
  onAdd: () => void;
  addLabel?: string;
  editingProductId?: number | null;
  inlineEditor?: ReactNode;
  globalDiscountPercent?: number;
  selectedIds?: number[];
  selectionDisabled?: boolean;
  onToggleSelect?: (id: number) => void;
  onSelectVisible?: (ids: number[], selected: boolean) => void;
}

type RowProps = {
  product: Product;
  highlighted: boolean;
  globalDiscountPercent?: number;
  selected?: boolean;
  selectionDisabled: boolean;
  now: number | null;
  onToggleSelect?: () => void;
  onEdit: () => void;
  onDelete: () => void;
};

function ProductRow({
  product,
  highlighted,
  globalDiscountPercent = 0,
  selected = false,
  selectionDisabled,
  now,
  dragHandle,
  setNodeRef,
  style,
  onToggleSelect,
  onEdit,
  onDelete,
}: RowProps & {
  dragHandle: ReactNode;
  setNodeRef?: (node: HTMLElement | null) => void;
  style?: CSSProperties;
}) {
  const schedule = now !== null && product.status !== "draft" &&
    isScheduledPublication(product.publishAt, now) ? product.publishAt : null;
  const appliedPercent = storeDiscountPercentFor(product.storeDiscount, globalDiscountPercent);
  const customerPrice = stackedUnitPrice(product.price, product.originalPrice, appliedPercent);

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`flex w-full min-w-0 flex-col gap-3 rounded-xl border border-admin-border bg-admin-surface p-3 transition hover:bg-white/[0.03] md:grid md:grid-cols-[auto_auto_5rem_minmax(0,1fr)_6.5rem_7.5rem_auto] md:items-center ${
        highlighted ? "ring-2 ring-admin-accent/50" : ""
      }`}
    >
      <div className="flex min-w-0 items-center gap-3 md:contents">
        {dragHandle}
        <input
          type="checkbox"
          className="h-4 w-4 shrink-0 accent-admin-accent"
          checked={selected}
          disabled={selectionDisabled}
          aria-label={`Select ${product.title}`}
          onChange={() => onToggleSelect?.()}
          onPointerDown={(event) => event.stopPropagation()}
        />
        <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-lg bg-white md:h-20 md:w-20">
          {product.img ? (
            <AdminProductImage
              src={product.img}
              size="thumb"
              className="h-full w-full object-contain"
              objectPosition={product.images?.[0]?.objectPosition}
              cropZoom={product.images?.[0]?.cropZoom}
              cropMode={product.images?.[0]?.cropMode}
            />
          ) : null}
        </div>
        <div className="min-w-0 flex-1">
          <p className="font-semibold leading-snug [overflow-wrap:anywhere] md:truncate">{product.title}</p>
          <p className="text-xs text-admin-muted [overflow-wrap:anywhere]">
            #{product.id} · {formatProductBrand(product)}
          </p>
        </div>
      </div>
      <div className="flex items-center justify-between gap-3 md:contents">
        <div className="flex min-w-0 flex-col items-start gap-1 md:contents">
          <span className="text-base font-semibold tabular-nums text-admin-text">
            {product.price > 0 ? `₪${customerPrice}` : "—"}
            {appliedPercent > 0 && product.price > 0 ? (
              <span className="mt-0.5 block text-xs font-normal text-admin-muted">base ₪{product.price}</span>
            ) : null}
          </span>
          <div className="flex flex-col items-start gap-1 md:items-center">
            {schedule ? (
              <span className="text-left text-xs text-admin-muted md:text-center">
                Scheduled · <time dateTime={schedule}>{formatPublicationTime(schedule)}</time>
              </span>
            ) : null}
            <span className={`admin-pill ${STATUS_BADGE_CLASS[product.status]}`}>
              {STATUS_LABELS[product.status]}
            </span>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button type="button" className="admin-btn min-h-[40px] px-3 py-2 text-xs md:min-h-0 md:py-1" onClick={onEdit}>
            Edit
          </button>
          <button
            type="button"
            className="admin-btn admin-btn-danger min-h-[40px] px-3 py-2 text-xs md:min-h-0 md:py-1"
            onClick={onDelete}
          >
            Delete
          </button>
        </div>
      </div>
    </div>
  );
}

function StaticRow(props: RowProps) {
  return (
    <ProductRow
      {...props}
      dragHandle={
        <button
          type="button"
          className="shrink-0 rounded-md p-1 text-admin-muted opacity-40"
          aria-hidden
          tabIndex={-1}
          disabled
        >
          <GripVertical size={16} />
        </button>
      }
    />
  );
}

function SortableRow(props: RowProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: String(props.product.id),
  });

  return (
    <ProductRow
      {...props}
      setNodeRef={setNodeRef}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        opacity: isDragging ? 0.5 : 1,
      }}
      dragHandle={
        <button
          type="button"
          className="cursor-grab shrink-0 rounded-md p-1 text-admin-muted hover:bg-white/5 active:cursor-grabbing"
          {...attributes}
          {...listeners}
        >
          <GripVertical size={16} />
        </button>
      }
    />
  );
}

export function ProductList({
  products,
  highlightedId,
  onEdit,
  onDelete,
  onReorder,
  onAdd,
  addLabel,
  editingProductId,
  inlineEditor,
  globalDiscountPercent = 0,
  selectedIds = [],
  selectionDisabled = false,
  onToggleSelect,
  onSelectVisible,
}: ProductListProps) {
  const [brandFilter, setBrandFilter] = useState("");
  const [search, setSearch] = useState("");
  const [now, setNow] = useState<number | null>(null);
  // @dnd-kit accessibility IDs differ between SSR and the client; mount DnD after hydrate.
  const [dndReady, setDndReady] = useState(false);

  useEffect(() => {
    setDndReady(true);
  }, []);

  useEffect(() => {
    const updateTime = () => setNow(Date.now());
    updateTime();
    const timer = setInterval(updateTime, 10_000);
    return () => clearInterval(timer);
  }, []);

  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const brands = useMemo(
    () => [...new Set(products.flatMap((p) => getProductBrands(p)))].sort(),
    [products],
  );

  const filtered = useMemo(() => {
    let list = products;
    if (brandFilter) list = list.filter((p) => productHasBrand(p, brandFilter));
    if (search) {
      const q = search.toLowerCase();
      list = list.filter(
        (p) =>
          p.title.toLowerCase().includes(q) ||
          getProductBrands(p).some((brand) => brand.toLowerCase().includes(q)),
      );
    }
    return list;
  }, [products, brandFilter, search]);

  const grouped = useMemo(() => {
    const map = new Map<string, Map<ProductCategory, Product[]>>();
    for (const p of filtered) {
      if (!map.has(p.brand)) map.set(p.brand, new Map());
      const catMap = map.get(p.brand)!;
      if (!catMap.has(p.category)) catMap.set(p.category, []);
      catMap.get(p.category)!.push(p);
    }
    return map;
  }, [filtered]);

  const handleDragEnd = (categoryProducts: Product[]) => (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const ids = categoryProducts.map((p) => String(p.id));
    const oldIndex = ids.indexOf(String(active.id));
    const newIndex = ids.indexOf(String(over.id));
    if (oldIndex < 0 || newIndex < 0) return;

    const reordered = arrayMove(categoryProducts, oldIndex, newIndex);
    const reorderedIds = reordered.map((p) => p.id);

    const allIds = products.map((p) => p.id);
    const catIdSet = new Set(categoryProducts.map((p) => p.id));
    const withoutCat = allIds.filter((id) => !catIdSet.has(id));
    const insertAt = allIds.findIndex((id) => id === categoryProducts[0]?.id);
    const next = [
      ...withoutCat.slice(0, insertAt >= 0 ? insertAt : withoutCat.length),
      ...reorderedIds,
      ...withoutCat.slice(insertAt >= 0 ? insertAt : withoutCat.length),
    ].filter((id, i, arr) => arr.indexOf(id) === i);

    onReorder(next);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <input
          placeholder="Search products…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="admin-input w-full max-w-none sm:max-w-xs"
        />
        <select
          value={brandFilter}
          onChange={(e) => setBrandFilter(e.target.value)}
          className="admin-input w-full sm:w-auto"
        >
          <option value="">All brands</option>
          {brands.map((b) => (
            <option key={b} value={b}>
              {b}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="admin-btn shrink-0"
          disabled={selectionDisabled}
          onClick={() => {
            const ids = filtered.map((product) => product.id);
            const allSelected = ids.length > 0 && ids.every((id) => selectedIds.includes(id));
            onSelectVisible?.(ids, !allSelected);
          }}
        >
          {filtered.length > 0 && filtered.every((product) => selectedIds.includes(product.id))
            ? "Clear shown"
            : "Select shown"}
        </button>
        <button type="button" className="admin-btn admin-btn-primary ml-auto shrink-0 gap-1.5" onClick={onAdd}>
          <Plus size={16} />
          {addLabel ?? "Add product"}
        </button>
      </div>

      {[...grouped.entries()].map(([brand, catMap]) => (
        <div key={brand} className="admin-card overflow-hidden">
          <div className="border-b border-admin-border bg-admin-panel/50 px-4 py-3 font-semibold">
            {brand}
          </div>
          {[...catMap.entries()].map(([category, catProducts]) => (
            <div key={category} className="p-3">
              <p className="mb-2 text-xs font-medium capitalize text-admin-muted">{category}</p>
              {dndReady ? (
                <DndContext
                  id={`catalog-${brand}-${category}`}
                  sensors={sensors}
                  collisionDetection={closestCenter}
                  onDragEnd={handleDragEnd(catProducts)}
                >
                  <SortableContext
                    items={catProducts.map((p) => String(p.id))}
                    strategy={verticalListSortingStrategy}
                  >
                    <div className="space-y-2">
                      {catProducts.map((p) => (
                        <Fragment key={p.id}>
                          <SortableRow
                            product={p}
                            highlighted={highlightedId === p.id}
                            globalDiscountPercent={globalDiscountPercent}
                            selected={selectedIds.includes(p.id)}
                            selectionDisabled={selectionDisabled}
                            now={now}
                            onToggleSelect={() => onToggleSelect?.(p.id)}
                            onEdit={() => onEdit(p)}
                            onDelete={() => onDelete(p.id)}
                          />
                          {editingProductId === p.id && inlineEditor ? (
                            <div className="my-3 rounded-xl border border-admin-accent/30 bg-admin-accent/5 p-4">
                              {inlineEditor}
                            </div>
                          ) : null}
                        </Fragment>
                      ))}
                    </div>
                  </SortableContext>
                </DndContext>
              ) : (
                <div className="space-y-2">
                  {catProducts.map((p) => (
                    <Fragment key={p.id}>
                      <StaticRow
                        product={p}
                        highlighted={highlightedId === p.id}
                        globalDiscountPercent={globalDiscountPercent}
                        selected={selectedIds.includes(p.id)}
                        selectionDisabled={selectionDisabled}
                        now={now}
                        onToggleSelect={() => onToggleSelect?.(p.id)}
                        onEdit={() => onEdit(p)}
                        onDelete={() => onDelete(p.id)}
                      />
                      {editingProductId === p.id && inlineEditor ? (
                        <div className="my-3 rounded-xl border border-admin-accent/30 bg-admin-accent/5 p-4">
                          {inlineEditor}
                        </div>
                      ) : null}
                    </Fragment>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      ))}

      {filtered.length === 0 ? (
        <p className="py-12 text-center text-admin-muted">No products match filters.</p>
      ) : null}
    </div>
  );
}

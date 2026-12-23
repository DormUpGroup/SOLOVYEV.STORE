"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  LayoutDashboard,
  Package,
  Clock,
  Sparkles,
  Users,
  ShoppingBag,
  BarChart3,
  HelpCircle,
  Settings,
  LineChart,
  Store,
  Tags,
  LogOut,
  Menu,
  RefreshCw,
  Upload,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { Product, StoreConfig } from "@/lib/types";
import { getAvailableBrandNames } from "@/lib/product-brands";
import { countBrandsMissingLogo, type BrandLogoMap } from "@/lib/products";
import { fetchAdminBrandLogos } from "@/lib/admin-brand-logo-upload-client";
import { AdminClient } from "@/components/admin/cms/AdminClient";
import { LegacyTabs } from "@/components/admin/legacy/LegacyTabs";
import { UsersTab } from "@/components/admin/commerce/UsersTab";
import { OrdersTab } from "@/components/admin/commerce/OrdersTab";
import { ReportingTab } from "@/components/admin/commerce/ReportingTab";
import { BrandsTab } from "@/components/admin/cms/BrandsTab";
import styles from "@/app/admin/admin.module.css";

type Tab =
  | "overview"
  | "catalog"
  | "made_to_order"
  | "brand_new"
  | "brands"
  | "users"
  | "orders"
  | "reporting"
  | "faq"
  | "settings"
  | "analytics";

const TAB_LABELS: Record<Tab, string> = {
  overview: "Overview",
  catalog: "Catalog",
  made_to_order: "Made to order",
  brand_new: "Brand new",
  brands: "Brands",
  users: "Users",
  orders: "Orders",
  reporting: "Reporting",
  faq: "FAQ",
  settings: "Settings",
  analytics: "Analytics",
};

const TAB_ICONS: Record<Tab, LucideIcon> = {
  overview: LayoutDashboard,
  catalog: Package,
  made_to_order: Clock,
  brand_new: Sparkles,
  brands: Tags,
  users: Users,
  orders: ShoppingBag,
  reporting: BarChart3,
  faq: HelpCircle,
  settings: Settings,
  analytics: LineChart,
};

const NAV_GROUPS: Array<{ label: string; tabs: Tab[] }> = [
  { label: "Store", tabs: ["catalog", "made_to_order", "brand_new", "brands"] },
  { label: "Commerce", tabs: ["orders", "users", "reporting"] },
  { label: "Content", tabs: ["faq", "settings"] },
  { label: "Insights", tabs: ["overview", "analytics"] },
];

interface AdminShellProps {
  initialProducts: Product[];
}

export function AdminShell({ initialProducts }: AdminShellProps) {
  const [tab, setTab] = useState<Tab>("catalog");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [toast, setToast] = useState<{ msg: string; ok: boolean } | null>(null);
  const [config, setConfig] = useState<StoreConfig | null>(null);
  const [products, setProducts] = useState(initialProducts);
  const [uploadedLogos, setUploadedLogos] = useState<BrandLogoMap>({});
  const [logosReady, setLogosReady] = useState(false);
  const [unseenOrderCount, setUnseenOrderCount] = useState(0);

  const showToast = useCallback((msg: string, ok = true) => {
    setToast({ msg, ok });
    setTimeout(() => setToast(null), ok ? 3500 : 12000);
  }, []);

  useEffect(() => {
    fetch("/api/admin/config")
      .then((r) => r.json())
      .then((json) => setConfig(json.config ?? null))
      .catch(() => undefined);
  }, []);

  const refreshLogos = useCallback(async () => {
    try {
      setUploadedLogos(await fetchAdminBrandLogos());
    } catch {
      /* Keep the last known logo map if the refresh fails. */
    } finally {
      setLogosReady(true);
    }
  }, []);

  const refreshUnseenOrders = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/orders/unseen");
      const json = (await res.json()) as { count?: number };
      if (!res.ok) return;
      setUnseenOrderCount(Math.max(0, Number(json.count) || 0));
    } catch {
      /* Keep the last known unseen count if the poll fails. */
    }
  }, []);

  const refreshProducts = useCallback(async () => {
    const res = await fetch("/api/admin/products");
    if (!res.ok) {
      showToast("Failed to load products", false);
    } else {
      const json = await res.json();
      setProducts(json.products ?? []);
    }
    await refreshLogos();
    await refreshUnseenOrders();
  }, [refreshLogos, refreshUnseenOrders, showToast]);

  useEffect(() => {
    void refreshProducts();
  }, [refreshProducts]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      void refreshUnseenOrders();
    }, 15000);
    return () => window.clearInterval(timer);
  }, [refreshUnseenOrders]);

  const missingLogoCount = logosReady
    ? countBrandsMissingLogo(getAvailableBrandNames(products), uploadedLogos)
    : 0;

  const rememberUploadedLogo = useCallback((slug: string, logoUrl: string) => {
    setUploadedLogos((prev) => ({ ...prev, [slug]: logoUrl }));
  }, []);

  const rememberOrderSeen = useCallback(() => {
    setUnseenOrderCount((count) => Math.max(0, count - 1));
  }, []);

  const publish = async () => {
    const res = await fetch("/api/admin/publish", { method: "POST" });
    if (res.ok) {
      showToast("Published — site cache refreshed");
      setDirty(false);
    } else {
      showToast("Publish failed", false);
    }
  };

  const logout = () => {
    const form = document.createElement("form");
    form.method = "POST";
    form.action = "/api/auth/logout";
    document.body.appendChild(form);
    form.submit();
  };

  const selectTab = (next: Tab) => {
    setTab(next);
    setSidebarOpen(false);
  };

  return (
    <div className={`${styles.adminRoot} admin-cms`}>
      {sidebarOpen ? (
        <button
          type="button"
          className={styles.backdrop}
          aria-label="Close menu"
          onClick={() => setSidebarOpen(false)}
        />
      ) : null}

      <div className={styles.shell}>
        <aside className={`${styles.sidebar} ${sidebarOpen ? styles.sidebarOpen : ""}`}>
          <div className={styles.brand}>Solovyev Store</div>

          {NAV_GROUPS.map((group) => (
            <div key={group.label} className={styles.navGroup}>
              <span className={styles.navGroupLabel}>{group.label}</span>
              {group.tabs.map((t) => {
                const Icon = TAB_ICONS[t];
                return (
                  <button
                    key={t}
                    type="button"
                    className={`${styles.navBtn} ${tab === t ? styles.navBtnActive : ""}`}
                    onClick={() => selectTab(t)}
                    aria-label={
                      t === "brands" && missingLogoCount > 0
                        ? `Brands, ${missingLogoCount} logos missing`
                        : t === "orders" && unseenOrderCount > 0
                          ? `Orders, ${unseenOrderCount} new`
                          : undefined
                    }
                  >
                    <Icon size={18} strokeWidth={1.75} />
                    {TAB_LABELS[t]}
                    {t === "brands" && missingLogoCount > 0 ? (
                      <span className={styles.navBadge}>{missingLogoCount}</span>
                    ) : null}
                    {t === "orders" && unseenOrderCount > 0 ? (
                      <span className={styles.navBadge}>{unseenOrderCount}</span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          ))}

          <div className={styles.sidebarFoot}>
            <Link href="/" className={styles.navBtn}>
              <Store size={18} strokeWidth={1.75} />
              View store
            </Link>
            <button type="button" className={`${styles.navBtn} ${styles.btnDanger}`} onClick={logout}>
              <LogOut size={18} strokeWidth={1.75} />
              Log out
            </button>
          </div>
        </aside>

        <main className={styles.main}>
          <div className={styles.topbar}>
            <div className={styles.topbarMeta}>
              <button
                type="button"
                className={`${styles.btn} ${styles.menuBtn}`}
                aria-label="Open menu"
                onClick={() => setSidebarOpen((v) => !v)}
              >
                <Menu size={18} />
              </button>
              <div>
                <h1 className={styles.pageTitle}>{TAB_LABELS[tab]}</h1>
                {dirty ? <span className={styles.hint}>Unsaved changes</span> : null}
              </div>
            </div>
            <div className={styles.topbarActions}>
              <button type="button" className={styles.btn} onClick={refreshProducts}>
                <span className="inline-flex items-center gap-1.5">
                  <RefreshCw size={14} />
                  Refresh
                </span>
              </button>
              <button type="button" className={`${styles.btn} ${styles.btnPrimary}`} onClick={publish}>
                <span className="inline-flex items-center gap-1.5">
                  <Upload size={14} />
                  Publish to site
                </span>
              </button>
            </div>
          </div>

          {tab === "catalog" || tab === "made_to_order" || tab === "brand_new" ? (
            <AdminClient
              initialProducts={products}
              config={config}
              onProductsChange={setProducts}
              onConfigChange={setConfig}
              onBrandLogoUploaded={rememberUploadedLogo}
              mode={
                tab === "made_to_order"
                  ? "made_to_order"
                  : tab === "brand_new"
                    ? "brand_new"
                    : "catalog"
              }
            />
          ) : tab === "users" ? (
            <UsersTab showToast={showToast} />
          ) : tab === "orders" ? (
            <OrdersTab
              showToast={showToast}
              onOrderSeen={rememberOrderSeen}
              onUnseenOrdersRefresh={refreshUnseenOrders}
            />
          ) : tab === "reporting" ? (
            <ReportingTab showToast={showToast} />
          ) : tab === "brands" ? (
            <BrandsTab
              products={products}
              uploadedLogos={uploadedLogos}
              logosReady={logosReady}
              showToast={showToast}
              onLogoUploaded={rememberUploadedLogo}
            />
          ) : (
            <LegacyTabs
              tab={tab}
              products={products}
              onDirtyChange={setDirty}
              showToast={showToast}
            />
          )}
        </main>
      </div>

      {toast ? (
        <div className={`${styles.toast} ${toast.ok ? styles.toastOk : styles.toastErr}`}>{toast.msg}</div>
      ) : null}
    </div>
  );
}

"use client";

import { useRef, useState } from "react";
import { uploadAdminBrandLogo } from "@/lib/admin-brand-logo-upload-client";

interface BrandLogoUploadProps {
  brandName: string;
  slug: string;
  logoUrl?: string;
  compact?: boolean;
  onUploaded: (slug: string, logoUrl: string) => void;
}

export function BrandLogoUpload({
  brandName,
  slug,
  logoUrl,
  compact = false,
  onUploaded,
}: BrandLogoUploadProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const pickFile = () => inputRef.current?.click();

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setError("");
    try {
      const saved = await uploadAdminBrandLogo(file, brandName, slug);
      onUploaded(saved.slug, saved.logoUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  return (
    <div className={compact ? "space-y-2" : "flex flex-wrap items-center gap-3"}>
      {logoUrl ? (
        <span className="inline-flex h-10 w-[137px] items-center overflow-hidden rounded-md border border-admin-border bg-white px-1">
          {/* Admin preview of a local or Storage logo. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={logoUrl} alt="" className="h-full w-full object-contain object-left" />
        </span>
      ) : (
        <span className="text-xs text-admin-muted">No logo yet</span>
      )}
      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/svg+xml,.svg"
        className="hidden"
        onChange={(event) => void onFile(event.target.files?.[0])}
      />
      <button
        type="button"
        className="admin-btn px-3 py-1.5 text-xs"
        disabled={busy}
        onClick={pickFile}
      >
        {busy ? "Uploading…" : logoUrl ? "Replace logo" : "Upload logo"}
      </button>
      {error ? <p className="w-full text-xs text-admin-danger">{error}</p> : null}
    </div>
  );
}

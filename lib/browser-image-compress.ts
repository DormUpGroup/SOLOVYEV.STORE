/** Soft budget so multipart + headers stay under Vercel's ~4.5 MB function payload. */
export const CLIENT_UPLOAD_MAX_BYTES = Math.floor(3.5 * 1024 * 1024);

const MAX_EDGE = 2000;
const QUALITY_STEPS = [0.8, 0.7, 0.6, 0.5] as const;

function jpegFileName(original: string): string {
  const base = original.replace(/\.[^.]+$/, "") || "image";
  return `${base}.jpg`;
}

async function loadBitmap(file: File): Promise<ImageBitmap | HTMLImageElement> {
  if (typeof createImageBitmap === "function") {
    try {
      return await createImageBitmap(file);
    } catch {
      /* fall through to Image decode */
    }
  }

  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Failed to decode image"));
      el.src = url;
    });
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function drawToCanvas(
  source: ImageBitmap | HTMLImageElement,
): { canvas: HTMLCanvasElement; width: number; height: number } {
  const srcW = "naturalWidth" in source ? source.naturalWidth || source.width : source.width;
  const srcH = "naturalHeight" in source ? source.naturalHeight || source.height : source.height;
  const longEdge = Math.max(srcW, srcH);
  const scale = longEdge > MAX_EDGE ? MAX_EDGE / longEdge : 1;
  const width = Math.max(1, Math.round(srcW * scale));
  const height = Math.max(1, Math.round(srcH * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable");
  ctx.drawImage(source, 0, 0, width, height);
  return { canvas, width, height };
}

function canvasToBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) reject(new Error("Failed to encode JPEG"));
        else resolve(blob);
      },
      "image/jpeg",
      quality,
    );
  });
}

/**
 * Shrink / re-encode an image in the browser so the upload stays under Vercel's
 * serverless body limit. GIFs are left unchanged (caller/server enforce size).
 */
export async function compressImageForUpload(file: File): Promise<File> {
  const mime = (file.type || "").toLowerCase();
  if (mime === "image/gif") return file;

  let source: ImageBitmap | HTMLImageElement;
  try {
    source = await loadBitmap(file);
  } catch {
    return file;
  }

  try {
    const srcW = "naturalWidth" in source ? source.naturalWidth || source.width : source.width;
    const srcH = "naturalHeight" in source ? source.naturalHeight || source.height : source.height;
    const longEdge = Math.max(srcW, srcH);

    if (file.size <= CLIENT_UPLOAD_MAX_BYTES && longEdge <= MAX_EDGE) {
      return file;
    }

    const { canvas } = drawToCanvas(source);
    let best: Blob | null = null;

    for (const quality of QUALITY_STEPS) {
      const blob = await canvasToBlob(canvas, quality);
      best = blob;
      if (blob.size <= CLIENT_UPLOAD_MAX_BYTES) break;
    }

    if (!best) return file;

    // Prefer compressed when smaller; if somehow larger, keep original only if under budget.
    if (best.size >= file.size && file.size <= CLIENT_UPLOAD_MAX_BYTES) {
      return file;
    }

    return new File([best], jpegFileName(file.name), {
      type: "image/jpeg",
      lastModified: Date.now(),
    });
  } finally {
    if (typeof ImageBitmap !== "undefined" && source instanceof ImageBitmap) {
      source.close();
    }
  }
}

export function needsClientCompression(file: File): boolean {
  const mime = (file.type || "").toLowerCase();
  if (mime === "image/gif") return false;
  return file.size > CLIENT_UPLOAD_MAX_BYTES;
}

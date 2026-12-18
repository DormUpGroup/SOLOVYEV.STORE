/** Soft budget so multipart + headers stay under Vercel's ~4.5 MB function payload. */
export const CLIENT_UPLOAD_MAX_BYTES = Math.floor(3.5 * 1024 * 1024);

/** Hard stop before decoding. Larger files will not be sent as-is. */
const MAX_PICK_BYTES = 30 * 1024 * 1024;

const MAX_EDGE = 2000;
const EDGE_STEPS = [MAX_EDGE, 1600, 1200, 800] as const;
const QUALITY_STEPS = [0.8, 0.7, 0.6, 0.5, 0.4] as const;

export const PHOTO_PREPARE_MESSAGE =
  "Couldn't prepare this photo. Save it as a JPEG under 3 MB and try again.";

export const UPLOAD_NETWORK_MESSAGE =
  "Upload failed. Save the photo as a JPEG under 3 MB and try again.";

export class ImagePrepareError extends Error {
  constructor(message = PHOTO_PREPARE_MESSAGE) {
    super(message);
    this.name = "ImagePrepareError";
  }
}

function jpegFileName(original: string): string {
  const base = original.replace(/\.[^.]+$/, "") || "image";
  return `${base}.jpg`;
}

export function isHeicFile(file: File): boolean {
  const mime = (file.type || "").toLowerCase();
  if (
    mime === "image/heic" ||
    mime === "image/heif" ||
    mime === "image/heic-sequence" ||
    mime === "image/heif-sequence"
  ) {
    return true;
  }
  return /\.(heic|heif)$/i.test(file.name);
}

function isGif(file: File): boolean {
  const mime = (file.type || "").toLowerCase();
  if (mime === "image/gif") return true;
  if (mime.startsWith("image/")) return false;
  return /\.gif$/i.test(file.name);
}

function canUploadAsIs(file: File): boolean {
  const mime = (file.type || "").toLowerCase();
  return (
    (mime === "image/jpeg" || mime === "image/png" || mime === "image/webp") &&
    file.size <= CLIENT_UPLOAD_MAX_BYTES &&
    file.size > 0
  );
}

export function isPickableImage(file: File): boolean {
  const mime = (file.type || "").toLowerCase();
  if (mime.startsWith("image/")) return true;
  return /\.(jpe?g|png|webp|gif|heic|heif)$/i.test(file.name);
}

export function assertPickableSize(file: File): void {
  if (file.size > MAX_PICK_BYTES) throw new ImagePrepareError();
}

function sourceSize(source: ImageBitmap | HTMLImageElement): { width: number; height: number } {
  const width = "naturalWidth" in source ? source.naturalWidth || source.width : source.width;
  const height = "naturalHeight" in source ? source.naturalHeight || source.height : source.height;
  return { width, height };
}

/** Width/height from the file header, before a full decode. Ignores EXIF rotation. */
export async function imageHeaderSize(
  file: Blob,
): Promise<{ width: number; height: number } | null> {
  const buf = new Uint8Array(await file.slice(0, 256 * 1024).arrayBuffer());
  if (buf.length >= 24 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return {
      width: (buf[16]! << 24) | (buf[17]! << 16) | (buf[18]! << 8) | buf[19]!,
      height: (buf[20]! << 24) | (buf[21]! << 16) | (buf[22]! << 8) | buf[23]!,
    };
  }
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;

  let offset = 2;
  while (offset + 8 < buf.length) {
    if (buf[offset] !== 0xff) return null;
    while (offset + 1 < buf.length && buf[offset + 1] === 0xff) offset += 1;
    const marker = buf[offset + 1]!;
    // Start of scan follows the frame header. Dimensions are already stored before it.
    if (marker === 0xda || marker === 0xd9) return null;
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      return {
        height: (buf[offset + 5]! << 8) | buf[offset + 6]!,
        width: (buf[offset + 7]! << 8) | buf[offset + 8]!,
      };
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      offset += 2;
      continue;
    }
    const length = (buf[offset + 2]! << 8) | buf[offset + 3]!;
    if (length < 2) return null;
    offset += 2 + length;
  }
  return null;
}

async function loadBitmap(file: Blob): Promise<ImageBitmap | HTMLImageElement> {
  if (typeof createImageBitmap === "function") {
    const oriented = { imageOrientation: "from-image" as const };
    const header = await imageHeaderSize(file);
    const shouldLimitWidth = header ? header.width > MAX_EDGE : file.size > 1_500_000;
    if (shouldLimitWidth) {
      try {
        // Cap width during decode so a phone photo is not expanded to full
        // resolution. Height keeps its aspect; the canvas pass caps the long edge.
        return await createImageBitmap(file, {
          ...oriented,
          resizeWidth: MAX_EDGE,
          resizeQuality: "high",
        });
      } catch {
        /* options unsupported — decode without a resize hint */
      }
    }
    try {
      return await createImageBitmap(file, oriented);
    } catch {
      try {
        return await createImageBitmap(file);
      } catch {
        /* fall through to Image decode */
      }
    }
  }

  const url = URL.createObjectURL(file);
  try {
    return await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Failed to decode image"));
      el.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

function closeBitmap(source: ImageBitmap | HTMLImageElement): void {
  if (typeof ImageBitmap !== "undefined" && source instanceof ImageBitmap) {
    source.close();
  }
}

function drawToCanvas(
  source: ImageBitmap | HTMLImageElement,
  maxEdge: number,
): HTMLCanvasElement {
  const { width: srcW, height: srcH } = sourceSize(source);
  const longEdge = Math.max(srcW, srcH);
  const scale = longEdge > maxEdge ? maxEdge / longEdge : 1;
  const width = Math.max(1, Math.round(srcW * scale));
  const height = Math.max(1, Math.round(srcH * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new ImagePrepareError();
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(source, 0, 0, width, height);
  return canvas;
}

function canvasToBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) reject(new ImagePrepareError());
        else resolve(blob);
      },
      "image/jpeg",
      quality,
    );
  });
}

async function encodeUnderBudget(source: ImageBitmap | HTMLImageElement): Promise<Blob | null> {
  const { width, height } = sourceSize(source);
  if (!width || !height) return null;
  const longEdge = Math.max(width, height);
  const edges = [...new Set(EDGE_STEPS.map((edge) => Math.min(edge, longEdge)))];

  for (const edge of edges) {
    const canvas = drawToCanvas(source, edge);
    for (const quality of QUALITY_STEPS) {
      const blob = await canvasToBlob(canvas, quality);
      if (blob.size <= CLIENT_UPLOAD_MAX_BYTES) return blob;
    }
  }
  return null;
}

function jpegFile(blob: Blob, originalName: string): File {
  return new File([blob], jpegFileName(originalName), {
    type: "image/jpeg",
    lastModified: Date.now(),
  });
}

/** iPhone Safari decodes HEIC itself. Re-encode that bitmap to a small JPEG. */
async function heicFileToJpeg(file: File): Promise<File> {
  let source: ImageBitmap | HTMLImageElement;
  try {
    source = await loadBitmap(file);
  } catch {
    throw new ImagePrepareError();
  }

  try {
    const blob = await encodeUnderBudget(source);
    if (!blob) throw new ImagePrepareError();
    return jpegFile(blob, file.name);
  } finally {
    closeBitmap(source);
  }
}

/**
 * Shrink / re-encode an image so the upload stays under Vercel's body limit.
 * Never returns an original that is too large or not a JPEG/PNG/WebP/GIF:
 * a failed decode used to upload the raw file and Safari reported "Load failed".
 */
export async function compressImageForUpload(file: File): Promise<File> {
  assertPickableSize(file);

  if (isGif(file)) {
    if (file.size > CLIENT_UPLOAD_MAX_BYTES) throw new ImagePrepareError();
    return file;
  }

  // One decode. A second pass would hold the full phone photo in memory twice.
  if (isHeicFile(file)) return heicFileToJpeg(file);

  let source: ImageBitmap | HTMLImageElement;
  try {
    source = await loadBitmap(file);
  } catch {
    if (canUploadAsIs(file)) return file;
    throw new ImagePrepareError();
  }

  try {
    const { width, height } = sourceSize(source);
    const longEdge = Math.max(width, height);
    if (canUploadAsIs(file) && longEdge > 0 && longEdge <= MAX_EDGE) {
      return file;
    }

    const blob = await encodeUnderBudget(source);
    if (!blob) {
      if (canUploadAsIs(file)) return file;
      throw new ImagePrepareError();
    }
    if (blob.size >= file.size && canUploadAsIs(file)) return file;
    return jpegFile(blob, file.name);
  } finally {
    closeBitmap(source);
  }
}

export function needsClientCompression(file: File): boolean {
  if (isGif(file)) return false;
  if (isHeicFile(file)) return true;
  if (!canUploadAsIs(file) && file.size > 0) return true;
  return file.size > CLIENT_UPLOAD_MAX_BYTES;
}

function errorText(err: unknown): string {
  if (err instanceof Error) return err.message;
  return typeof err === "string" ? err : "";
}

/** Browser message when fetch() dies with no HTTP response, or the platform rejects the body. */
export function isUploadTransportFailure(err: unknown): boolean {
  const raw = errorText(err).trim();
  return (
    /^(?:load failed|failed to fetch|networkerror when attempting to fetch resource\.?)$/i.test(raw) ||
    /request entity too large|payload too large|function_payload_too_large/i.test(raw)
  );
}

export function uploadFailureMessage(err: unknown, fallback = "Save failed"): string {
  if (err instanceof ImagePrepareError) return err.message;
  if (isUploadTransportFailure(err)) return UPLOAD_NETWORK_MESSAGE;
  return errorText(err) || fallback;
}

/** Product save can fail for reasons other than the photo. Don't blame the JPEG then. */
export function saveFailureMessage(err: unknown, fallback = "Save failed"): string {
  if (err instanceof ImagePrepareError) return err.message;
  const raw = errorText(err);
  if (raw === UPLOAD_NETWORK_MESSAGE || raw === PHOTO_PREPARE_MESSAGE) return raw;
  if (isUploadTransportFailure(err)) return "Save failed. Check your connection and try again.";
  return raw || fallback;
}

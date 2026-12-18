/** Public product-photo bucket. Final files are WebP; this prefix is only the raw upload. */
export const PRODUCT_BUCKET = "product-images";

const INCOMING_IMAGE_PATH =
  /^incoming\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp|gif)$/i;

export function isIncomingImagePath(path: string): boolean {
  return INCOMING_IMAGE_PATH.test(path);
}

export function extensionForMime(mime: string): "jpg" | "png" | "webp" | "gif" | null {
  switch (mime.toLowerCase()) {
    case "image/jpeg":
      return "jpg";
    case "image/png":
      return "png";
    case "image/webp":
      return "webp";
    case "image/gif":
      return "gif";
    default:
      return null;
  }
}

export function mimeForIncomingPath(path: string): string {
  const ext = path.split(".").pop()?.toLowerCase();
  switch (ext) {
    case "jpg":
      return "image/jpeg";
    case "png":
      return "image/png";
    case "webp":
      return "image/webp";
    case "gif":
      return "image/gif";
    default:
      return "";
  }
}

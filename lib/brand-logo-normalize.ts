export const BRAND_LOGO_CANVAS_W = 960;
export const BRAND_LOGO_CANVAS_H = 280;
const MAX_W = Math.floor(BRAND_LOGO_CANVAS_W * 0.92);
const MAX_H = Math.floor(BRAND_LOGO_CANVAS_H * 0.78);

type BBox = { left: number; top: number; width: number; height: number };

function contentBBox(
  data: Buffer,
  width: number,
  height: number,
): BBox | null {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  let alphaMinX = width;
  let alphaMinY = height;
  let alphaMaxX = -1;
  let alphaMaxY = -1;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4;
      const r = data[i] ?? 0;
      const g = data[i + 1] ?? 0;
      const b = data[i + 2] ?? 0;
      const a = data[i + 3] ?? 0;
      if (a < 20) continue;

      if (x < alphaMinX) alphaMinX = x;
      if (y < alphaMinY) alphaMinY = y;
      if (x > alphaMaxX) alphaMaxX = x;
      if (y > alphaMaxY) alphaMaxY = y;

      // Treat near-white pixels as background to trim padded logos.
      if (r > 245 && g > 245 && b > 245) continue;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }

  if (maxX >= minX && maxY >= minY) {
    return {
      left: minX,
      top: minY,
      width: maxX - minX + 1,
      height: maxY - minY + 1,
    };
  }

  if (alphaMaxX >= alphaMinX && alphaMaxY >= alphaMinY) {
    return {
      left: alphaMinX,
      top: alphaMinY,
      width: alphaMaxX - alphaMinX + 1,
      height: alphaMaxY - alphaMinY + 1,
    };
  }

  return null;
}

/** Trim padding and fit the mark onto a 960×280 transparent canvas, left-aligned. */
export async function normalizeBrandLogo(
  buffer: Buffer,
  mime: string,
): Promise<Buffer> {
  const sharp = (await import("sharp")).default;
  const pipeline =
    mime === "image/svg+xml"
      ? sharp(buffer, { density: 216, limitInputPixels: 24_000_000 })
      : sharp(buffer, { limitInputPixels: 24_000_000 });

  const { data, info } = await pipeline
    .rotate()
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const bbox = contentBBox(data, info.width, info.height);
  const cropped = bbox
    ? await sharp(data, {
        raw: { width: info.width, height: info.height, channels: 4 },
      })
        .extract(bbox)
        .png()
        .toBuffer()
    : await sharp(data, {
        raw: { width: info.width, height: info.height, channels: 4 },
      })
        .png()
        .toBuffer();

  const meta = await sharp(cropped).metadata();
  const srcW = Math.max(1, meta.width ?? 1);
  const srcH = Math.max(1, meta.height ?? 1);
  const ratio = Math.min(MAX_W / srcW, MAX_H / srcH);
  const newW = Math.max(1, Math.round(srcW * ratio));
  const newH = Math.max(1, Math.round(srcH * ratio));
  const top = Math.floor((BRAND_LOGO_CANVAS_H - newH) / 2);

  const resized = await sharp(cropped)
    .resize(newW, newH, { fit: "fill" })
    .png()
    .toBuffer();

  return sharp({
    create: {
      width: BRAND_LOGO_CANVAS_W,
      height: BRAND_LOGO_CANVAS_H,
      channels: 4,
      background: { r: 255, g: 255, b: 255, alpha: 0 },
    },
  })
    .composite([{ input: resized, left: 0, top }])
    .png({ compressionLevel: 9 })
    .toBuffer();
}

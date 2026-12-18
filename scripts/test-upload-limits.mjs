import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CLIENT_UPLOAD_MAX_BYTES,
  needsClientCompression,
} from "../lib/browser-image-compress.ts";
import {
  isAllowedImageMime,
  MAX_UPLOAD_BYTES,
  optimizeImage,
} from "../lib/image-optimize.ts";

const VERCEL_BODY_LIMIT = 4.5 * 1024 * 1024;

test("upload budgets stay under Vercel serverless body limit", () => {
  assert.equal(MAX_UPLOAD_BYTES, 4 * 1024 * 1024);
  assert.ok(CLIENT_UPLOAD_MAX_BYTES < MAX_UPLOAD_BYTES);
  assert.ok(MAX_UPLOAD_BYTES < VERCEL_BODY_LIMIT);
  assert.ok(CLIENT_UPLOAD_MAX_BYTES < VERCEL_BODY_LIMIT);
});

test("needsClientCompression flags oversized non-GIF files", () => {
  const big = new File([new Uint8Array(CLIENT_UPLOAD_MAX_BYTES + 1)], "big.jpg", {
    type: "image/jpeg",
  });
  const small = new File([new Uint8Array(100)], "small.jpg", { type: "image/jpeg" });
  const gif = new File([new Uint8Array(CLIENT_UPLOAD_MAX_BYTES + 1)], "anim.gif", {
    type: "image/gif",
  });
  assert.equal(needsClientCompression(big), true);
  assert.equal(needsClientCompression(small), false);
  assert.equal(needsClientCompression(gif), false);
});

test("allowed MIME types match admin upload policy", () => {
  assert.equal(isAllowedImageMime("image/jpeg"), true);
  assert.equal(isAllowedImageMime("image/png"), true);
  assert.equal(isAllowedImageMime("image/webp"), true);
  assert.equal(isAllowedImageMime("image/gif"), true);
  assert.equal(isAllowedImageMime("image/heic"), false);
  assert.equal(isAllowedImageMime(""), false);
});

test("server optimize shrinks a large noisy JPEG under the upload cap", async () => {
  const sharp = (await import("sharp")).default;
  const width = 4500;
  const height = 3000;
  const pixels = Buffer.alloc(width * height * 3);
  for (let i = 0; i < pixels.length; i++) pixels[i] = (i * 37) & 255;

  const raw = await sharp(pixels, { raw: { width, height, channels: 3 } })
    .jpeg({ quality: 100 })
    .toBuffer();

  assert.ok(raw.length > MAX_UPLOAD_BYTES, `fixture ${raw.length} should exceed server cap`);

  const optimized = await optimizeImage(raw, "image/jpeg");
  assert.equal(optimized.contentType, "image/webp");
  assert.equal(optimized.ext, "webp");
  assert.ok(
    optimized.buffer.length <= MAX_UPLOAD_BYTES,
    `optimized ${optimized.buffer.length} bytes exceeds ${MAX_UPLOAD_BYTES}`,
  );

  const meta = await sharp(optimized.buffer).metadata();
  assert.ok((meta.width ?? 0) <= 2000);
  assert.ok((meta.height ?? 0) <= 2000);
});

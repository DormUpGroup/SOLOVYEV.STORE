import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CLIENT_UPLOAD_MAX_BYTES,
  ImagePrepareError,
  PHOTO_PREPARE_MESSAGE,
  UPLOAD_NETWORK_MESSAGE,
  compressImageForUpload,
  imageHeaderSize,
  isPickableImage,
  needsClientCompression,
  saveFailureMessage,
  uploadFailureMessage,
} from "../lib/browser-image-compress.ts";
import {
  isAllowedImageMime,
  MAX_UPLOAD_BYTES,
  optimizeImage,
} from "../lib/image-optimize.ts";
import {
  extensionForMime,
  isIncomingImagePath,
  mimeForIncomingPath,
} from "../lib/incoming-upload.ts";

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

test("needsClientCompression flags phone HEIC even when the file is small", () => {
  const heic = new File([new Uint8Array(100)], "IMG_209.HEIC", { type: "image/heic" });
  const heif = new File([new Uint8Array(100)], "shot.heif", { type: "" });
  const jpegNamedHeic = new File([new Uint8Array(100)], "already.jpg", { type: "image/jpeg" });
  assert.equal(needsClientCompression(heic), true);
  assert.equal(needsClientCompression(heif), true);
  assert.equal(needsClientCompression(jpegNamedHeic), false);
});

test("isPickableImage accepts photos and rejects other files", () => {
  assert.equal(isPickableImage(new File([new Uint8Array(1)], "a.heic", { type: "" })), true);
  assert.equal(isPickableImage(new File([new Uint8Array(1)], "a.jpg", { type: "image/jpeg" })), true);
  assert.equal(isPickableImage(new File([new Uint8Array(1)], "a.pdf", { type: "application/pdf" })), false);
  assert.equal(isPickableImage(new File([new Uint8Array(1)], "a.txt", { type: "" })), false);
});

test("a JPEG named .gif is still compressed when it is too large", () => {
  const misnamed = new File([new Uint8Array(CLIENT_UPLOAD_MAX_BYTES + 1)], "photo.gif", {
    type: "image/jpeg",
  });
  assert.equal(needsClientCompression(misnamed), true);
});

test("undecodable oversized and HEIC files are refused instead of uploaded raw", async () => {
  const big = new File([new Uint8Array(CLIENT_UPLOAD_MAX_BYTES + 1)], "raw-phone.jpg", {
    type: "image/jpeg",
  });
  const heic = new File([new Uint8Array(64)], "IMG.HEIC", { type: "image/heic" });
  const huge = new File([new Uint8Array(1)], "too-big.jpg", { type: "image/jpeg" });
  Object.defineProperty(huge, "size", { value: 31 * 1024 * 1024 });

  const bigGif = new File([new Uint8Array(1)], "anim.gif", { type: "image/gif" });
  Object.defineProperty(bigGif, "size", { value: CLIENT_UPLOAD_MAX_BYTES + 1 });

  await assert.rejects(compressImageForUpload(big), ImagePrepareError);
  await assert.rejects(compressImageForUpload(heic), ImagePrepareError);
  await assert.rejects(compressImageForUpload(huge), ImagePrepareError);
  await assert.rejects(compressImageForUpload(bigGif), ImagePrepareError);

  const smallGif = new File([new Uint8Array(32)], "ok.gif", { type: "image/gif" });
  assert.equal(await compressImageForUpload(smallGif), smallGif);

  const smallJpeg = new File([new Uint8Array(32)], "ok.jpg", { type: "image/jpeg" });
  assert.equal(await compressImageForUpload(smallJpeg), smallJpeg);
});

test("upload errors blame the photo, other save errors do not", () => {
  assert.equal(uploadFailureMessage(new Error("Load failed")), UPLOAD_NETWORK_MESSAGE);
  assert.equal(uploadFailureMessage(new Error("Failed to fetch")), UPLOAD_NETWORK_MESSAGE);
  assert.equal(
    uploadFailureMessage(new Error("NetworkError when attempting to fetch resource.")),
    UPLOAD_NETWORK_MESSAGE,
  );
  assert.equal(uploadFailureMessage("payload too large"), UPLOAD_NETWORK_MESSAGE);
  assert.equal(uploadFailureMessage(new ImagePrepareError()), PHOTO_PREPARE_MESSAGE);
  assert.equal(
    uploadFailureMessage(new Error("Invalid type: image/heic")),
    "Invalid type: image/heic",
  );
  assert.equal(
    uploadFailureMessage(new Error("Upload failed for a.jpg: Failed to fetch from storage")),
    "Upload failed for a.jpg: Failed to fetch from storage",
  );

  assert.equal(saveFailureMessage(new Error("Load failed")), "Save failed. Check your connection and try again.");
  assert.equal(saveFailureMessage(new Error(UPLOAD_NETWORK_MESSAGE)), UPLOAD_NETWORK_MESSAGE);
  assert.equal(saveFailureMessage(new ImagePrepareError()), PHOTO_PREPARE_MESSAGE);
  assert.equal(saveFailureMessage(new Error("Title required")), "Title required");
  assert.equal(saveFailureMessage("Save failed"), "Save failed");
});

test("incoming upload paths stay inside the temporary prefix", () => {
  const id = "550e8400-e29b-41d4-a716-446655440000";
  assert.equal(isIncomingImagePath(`incoming/${id}.jpg`), true);
  assert.equal(isIncomingImagePath(`incoming/${id}.png`), true);
  assert.equal(isIncomingImagePath(`${id}.webp`), false);
  assert.equal(isIncomingImagePath(`incoming/../${id}.jpg`), false);
  assert.equal(isIncomingImagePath(`incoming/${id}.heic`), false);
  assert.equal(extensionForMime("image/jpeg"), "jpg");
  assert.equal(extensionForMime("image/heic"), null);
  assert.equal(mimeForIncomingPath(`incoming/${id}.gif`), "image/gif");
});

test("imageHeaderSize reads JPEG and PNG dimensions without decoding pixels", async () => {
  const sharp = (await import("sharp")).default;
  const jpeg = await sharp({
    create: { width: 4500, height: 3000, channels: 3, background: { r: 20, g: 40, b: 60 } },
  })
    .jpeg()
    .withMetadata({ orientation: 6 })
    .toBuffer();
  const png = await sharp({
    create: { width: 80, height: 40, channels: 3, background: { r: 1, g: 2, b: 3 } },
  })
    .png()
    .toBuffer();

  assert.deepEqual(await imageHeaderSize(new File([jpeg], "phone.jpg", { type: "image/jpeg" })), {
    width: 4500,
    height: 3000,
  });
  assert.deepEqual(await imageHeaderSize(new File([png], "tiny.png", { type: "image/png" })), {
    width: 80,
    height: 40,
  });
  assert.equal(await imageHeaderSize(new File([new Uint8Array([1, 2, 3, 4])], "nope.bin")), null);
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

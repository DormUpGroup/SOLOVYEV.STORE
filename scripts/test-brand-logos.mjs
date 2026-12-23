import assert from "node:assert/strict";
import { describe, it } from "node:test";
import sharp from "sharp";
import {
  hasKnownBrandLogo,
  resolveBrandLogoPath,
} from "../lib/brand-logo-path.ts";
import {
  BRAND_LOGO_CANVAS_H,
  BRAND_LOGO_CANVAS_W,
  normalizeBrandLogo,
} from "../lib/brand-logo-normalize.ts";

describe("brand logo path", () => {
  const staticLogos = {
    nike: "/assets/brands/nike.png",
    dandg: "/assets/brands/dandg.svg",
  };

  it("prefers an uploaded logo over the static file", () => {
    const path = resolveBrandLogoPath(
      "Nike",
      staticLogos,
      { nike: "https://cdn.example/brand-logos/nike.png?v=2" },
      "static",
    );
    assert.equal(path, "https://cdn.example/brand-logos/nike.png?v=2");
  });

  it("falls back to the static logo when nothing was uploaded", () => {
    const path = resolveBrandLogoPath("Nike", staticLogos, {}, "static");
    assert.equal(path, "/assets/brands/nike.png?v=static");
  });

  it("treats a brand as missing when neither map has a logo", () => {
    assert.equal(hasKnownBrandLogo("New Label", staticLogos, {}), false);
    assert.equal(hasKnownBrandLogo("Nike", staticLogos, {}), true);
  });
});

describe("brand logo normalize", () => {
  it("trims padding and fits the mark onto a 960x280 canvas", async () => {
    const padded = await sharp({
      create: {
        width: 400,
        height: 200,
        channels: 4,
        background: { r: 255, g: 255, b: 255, alpha: 1 },
      },
    })
      .composite([
        {
          input: await sharp({
            create: {
              width: 80,
              height: 40,
              channels: 4,
              background: { r: 10, g: 10, b: 10, alpha: 1 },
            },
          })
            .png()
            .toBuffer(),
          left: 160,
          top: 80,
        },
      ])
      .png()
      .toBuffer();

    const output = await normalizeBrandLogo(padded, "image/png");
    const meta = await sharp(output).metadata();
    assert.equal(meta.width, BRAND_LOGO_CANVAS_W);
    assert.equal(meta.height, BRAND_LOGO_CANVAS_H);
    assert.equal(meta.format, "png");

    const { data, info } = await sharp(output)
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });

    let opaque = 0;
    let minX = info.width;
    let maxX = -1;
    for (let y = 0; y < info.height; y += 1) {
      for (let x = 0; x < info.width; x += 1) {
        const alpha = data[(y * info.width + x) * 4 + 3] ?? 0;
        if (alpha < 20) continue;
        opaque += 1;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
      }
    }

    assert.ok(opaque > 0);
    assert.equal(minX, 0);
    assert.ok(maxX < BRAND_LOGO_CANVAS_W * 0.95);
  });
});

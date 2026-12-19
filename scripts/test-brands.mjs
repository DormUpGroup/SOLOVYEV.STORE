import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  countProductsForBrand,
  filterProductsByBrand,
  formatProductBrand,
  getAvailableBrandNames,
  getProductBrands,
  normalizeBrandSecondary,
  productHasBrand,
} from "../lib/product-brands.ts";

function product(overrides) {
  return {
    id: 1,
    brand: "Nike",
    title: "Item",
    ...overrides,
  };
}

describe("product brand helpers", () => {
  it("keeps a single-brand item on that brand only", () => {
    const item = product({ brand: "Gucci" });
    assert.deepEqual(getProductBrands(item), ["Gucci"]);
    assert.equal(productHasBrand(item, "Gucci"), true);
    assert.equal(productHasBrand(item, "Nike"), false);
    assert.equal(formatProductBrand(item), "Gucci");
  });

  it("finds a collab by both brands", () => {
    const item = product({
      brand: "Nike",
      brandSecondary: "Off-White",
      title: "Nike & Off White rubber dunk yellow",
    });
    assert.deepEqual(getProductBrands(item), ["Nike", "Off-White"]);
    assert.equal(productHasBrand(item, "Nike"), true);
    assert.equal(productHasBrand(item, "Off-White"), true);
    assert.equal(formatProductBrand(item), "Nike / Off-White");
  });

  it("drops empty, spaced, and duplicate secondary brands", () => {
    assert.equal(normalizeBrandSecondary("Nike", "  "), undefined);
    assert.equal(normalizeBrandSecondary("Nike", " nike "), undefined);
    assert.equal(normalizeBrandSecondary("Nike", "  Off-White  "), "Off-White");
    assert.deepEqual(
      getProductBrands(product({ brand: " Nike ", brandSecondary: "Nike" })),
      ["Nike"],
    );
  });

  it("reads every brand from the brands array", () => {
    const item = product({
      brand: "Nike",
      brands: ["Nike", "Off-White", "Supreme", " nike ", ""],
    });
    assert.deepEqual(getProductBrands(item), ["Nike", "Off-White", "Supreme"]);
    assert.equal(productHasBrand(item, "Supreme"), true);
    assert.equal(formatProductBrand(item), "Nike / Off-White / Supreme");
  });

  it("falls back to brand and brandSecondary when brands is empty", () => {
    const item = product({
      brand: "Jordan",
      brandSecondary: "Supreme",
      brands: [],
    });
    assert.deepEqual(getProductBrands(item), ["Jordan", "Supreme"]);
  });
});

describe("brand catalog filters", () => {
  const items = [
    product({ id: 1, brand: "Gucci", title: "Gucci tee" }),
    product({
      id: 2,
      brand: "Nike",
      brandSecondary: "Off-White",
      title: "Nike & Off White dunk",
    }),
    product({ id: 3, brand: "Off-White", title: "Off White hoodie" }),
  ];

  it("lists a secondary brand even when it is not anyone's primary brand", () => {
    const brands = getAvailableBrandNames([
      product({ brand: "Jordan", brandSecondary: "Supreme" }),
    ]);
    assert.deepEqual(brands, ["Jordan", "Supreme"]);
  });

  it("counts a collab once on each of its brand pages", () => {
    assert.equal(countProductsForBrand("Nike", items), 1);
    assert.equal(countProductsForBrand("Off-White", items), 2);
    assert.equal(countProductsForBrand("Gucci", items), 1);
  });

  it("filters catalog products by either brand", () => {
    const offWhite = filterProductsByBrand(items, "Off-White");
    assert.deepEqual(
      offWhite.map((item) => item.id),
      [2, 3],
    );
  });

  it("finds a three-brand item on each brand page without duplicating cards", () => {
    const triple = [
      product({
        id: 4,
        brand: "Nike",
        brands: ["Nike", "Off-White", "Supreme"],
        title: "Triple collab",
      }),
      product({ id: 5, brand: "Supreme", title: "Supreme tee" }),
    ];
    assert.equal(countProductsForBrand("Nike", triple), 1);
    assert.equal(countProductsForBrand("Off-White", triple), 1);
    assert.equal(countProductsForBrand("Supreme", triple), 2);
    assert.deepEqual(
      filterProductsByBrand(triple, "Supreme").map((item) => item.id),
      [4, 5],
    );
    assert.deepEqual(getAvailableBrandNames(triple), ["Nike", "Off-White", "Supreme"]);
  });
});

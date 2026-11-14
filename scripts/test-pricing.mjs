import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { applyFirstOrderDiscount } from "../lib/first-order-discount.ts";
import {
  compareAtPrice,
  normalizeGlobalDiscountPercent,
  productsWithOwnDiscount,
  productsZeroedByGlobalDiscount,
  stackedUnitPrice,
  storeDiscountPercentFor,
} from "../lib/global-discount.ts";

/** Independent copy of stacked_unit_price() in SQL. Half away from zero, like numeric round. */
function sqlStackedUnitPrice(price, original, globalPercent) {
  const safePrice = Number.isFinite(price) ? price : 0;
  const percent = Number.isFinite(globalPercent) ? globalPercent : 0;
  if (safePrice <= 0 || percent <= 0) return Math.max(safePrice, 0);
  const capped = Math.min(percent, 100);
  const raw =
    original != null && original > safePrice
      ? (safePrice * 100 - original * capped) / 100
      : (safePrice * (100 - capped)) / 100;
  if (raw <= 0) return 0;
  return Math.round(raw);
}

function sqlFirstOrderAmount(gross) {
  if (gross <= 0) return 0;
  return Math.round((gross * 15) / 100);
}

describe("general discount percent", () => {
  it("keeps only a whole percent from 1 to 100", () => {
    assert.equal(normalizeGlobalDiscountPercent(10), 10);
    assert.equal(normalizeGlobalDiscountPercent("10"), 10);
    assert.equal(normalizeGlobalDiscountPercent(10.4), 10);
    assert.equal(normalizeGlobalDiscountPercent(10.5), 11);
    assert.equal(normalizeGlobalDiscountPercent(0), 0);
    assert.equal(normalizeGlobalDiscountPercent(0.4), 0);
    assert.equal(normalizeGlobalDiscountPercent(-5), 0);
    assert.equal(normalizeGlobalDiscountPercent(150), 100);
    assert.equal(normalizeGlobalDiscountPercent(""), 0);
    assert.equal(normalizeGlobalDiscountPercent(null), 0);
    assert.equal(normalizeGlobalDiscountPercent(undefined), 0);
    assert.equal(normalizeGlobalDiscountPercent("nope"), 0);
  });
});

describe("stacked unit price", () => {
  it("adds the general percent to the product discount, both off the old price", () => {
    assert.equal(stackedUnitPrice(800, 1000, 10), 700);
    assert.equal(stackedUnitPrice(830, 1000, 10), 730);
  });

  it("takes the general percent off the current price when there is no old price", () => {
    assert.equal(stackedUnitPrice(800, undefined, 10), 720);
    assert.equal(stackedUnitPrice(800, null, 10), 720);
    assert.equal(stackedUnitPrice(800, 800, 10), 720);
    assert.equal(stackedUnitPrice(1000, 900, 10), 900);
  });

  it("leaves the saved price alone when the general discount is off", () => {
    assert.equal(stackedUnitPrice(800, 1000, 0), 800);
    assert.equal(stackedUnitPrice(800, 1000, null), 800);
    assert.equal(stackedUnitPrice(0, 1000, 10), 0);
  });

  it("rounds half a shekel up and never goes below zero", () => {
    assert.equal(stackedUnitPrice(801, undefined, 10), 721);
    assert.equal(stackedUnitPrice(15, undefined, 10), 14);
    assert.equal(stackedUnitPrice(200, 1000, 30), 0);
    assert.equal(stackedUnitPrice(800, 1000, 90), 0);
    assert.equal(stackedUnitPrice(500, undefined, 100), 0);
  });

  it("matches the SQL function on a grid of prices", () => {
    const percents = [0, 1, 10, 15, 33, 50, 90, 100];
    for (let price = 0; price <= 4000; price += 37) {
      for (const percent of percents) {
        for (const original of [null, price, price + 13, price * 2]) {
          assert.equal(
            stackedUnitPrice(price, original, percent),
            sqlStackedUnitPrice(price, original, percent),
            `price ${price} original ${original} percent ${percent}`,
          );
        }
      }
    }
  });

  it("uses the old price as the crossed-out price, or the price before the general discount", () => {
    assert.equal(compareAtPrice(800, 1000, 10), 1000);
    assert.equal(compareAtPrice(800, undefined, 10), 800);
    assert.equal(compareAtPrice(800, 1000, 0), 1000);
    assert.equal(compareAtPrice(800, undefined, 0), undefined);
  });
});

describe("which products are affected", () => {
  const products = [
    { title: "own", price: 800, originalPrice: 1000 },
    { title: "plain", price: 800 },
    { title: "free", price: 200, originalPrice: 1000 },
    { title: "ask", price: 0, originalPrice: 500 },
  ];

  it("counts a product discount only when the old price is higher", () => {
    assert.deepEqual(
      productsWithOwnDiscount(products).map((product) => product.title),
      ["own", "free"],
    );
  });

  it("lists products whose combined discount wipes the price", () => {
    assert.deepEqual(
      productsZeroedByGlobalDiscount(products, 30).map((product) => product.title),
      ["free"],
    );
    assert.deepEqual(productsZeroedByGlobalDiscount(products, 10), []);
  });
});

describe("checkout charge", () => {
  it("applies 15% for a first order on top of the already reduced prices", () => {
    const gross = stackedUnitPrice(800, 1000, 10) + stackedUnitPrice(800, undefined, 10);
    assert.equal(gross, 1420);
    const sale = applyFirstOrderDiscount(gross);
    assert.equal(sale.discountAmount, 213);
    assert.equal(sale.total, 1207);
    assert.equal(sale.discountAmount, sqlFirstOrderAmount(gross));
  });

  it("charges two of the same reduced price without a first-order cut", () => {
    assert.equal(stackedUnitPrice(800, 1000, 10) * 2, 1400);
  });

  it("keeps each product discount when the general discount is removed", () => {
    assert.equal(stackedUnitPrice(800, 1000, 10), 700);
    assert.equal(stackedUnitPrice(800, 1000, 0), 800);
  });

  it("leaves products that were not selected at their own price", () => {
    assert.equal(storeDiscountPercentFor(false, 10), 0);
    assert.equal(storeDiscountPercentFor(true, 10), 10);
    assert.equal(stackedUnitPrice(800, 1000, storeDiscountPercentFor(false, 10)), 800);
    assert.equal(stackedUnitPrice(800, 1000, storeDiscountPercentFor(true, 10)), 700);
    assert.equal(stackedUnitPrice(800, undefined, storeDiscountPercentFor(false, 10)), 800);
  });

  it("uses the same first-order rounding as SQL for whole-shekel totals", () => {
    for (let gross = 0; gross <= 20000; gross += 1) {
      const js = gross > 0 ? applyFirstOrderDiscount(gross).discountAmount : 0;
      assert.equal(js, sqlFirstOrderAmount(gross), `gross ${gross}`);
    }
  });
});

describe("payment SQL", () => {
  it("stores the same unit-price formula the site uses", () => {
    const sql = readFileSync(
      new URL("../supabase/migrations/017_global_discount.sql", import.meta.url),
      "utf8",
    );
    assert.match(
      sql,
      /greatest\(0, round\(\(p_price \* 100 - p_original \* least\(p_global, 100\)\) \/ 100, 0\)\)/,
    );
    assert.match(
      sql,
      /greatest\(0, round\(p_price \* \(100 - least\(p_global, 100\)\) \/ 100, 0\)\)/,
    );
    assert.match(sql, /round\(v_gross \* 15 \/ 100, 0\)/);
    assert.match(sql, /stacked_unit_price\(p\.price, p\.original_price, v_global\)/);
    const selected = readFileSync(
      new URL("../supabase/migrations/018_store_discount_products.sql", import.meta.url),
      "utf8",
    );
    assert.match(selected, /store_discount boolean not null default false/);
    assert.match(selected, /case when p\.store_discount then v_global else 0 end/);
  });
});

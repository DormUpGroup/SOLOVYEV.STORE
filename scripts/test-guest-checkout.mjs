import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { normalizeOrderRef } from "../lib/checkout/order-ref.ts";
import { israelPhoneLocal } from "../lib/grow/client.ts";
import { createRateLimiter } from "../lib/rate-limit.ts";

const migration = readFileSync(
  new URL("../supabase/migrations/024_guest_checkout.sql", import.meta.url),
  "utf8",
);
const guestFunction = migration.slice(migration.indexOf("create or replace function public.create_guest_checkout_order"));

describe("order number from the lookup form", () => {
  it("accepts the number as shown and common ways of typing it", () => {
    assert.equal(normalizeOrderRef("SS-ABC1234567"), "SS-ABC1234567");
    assert.equal(normalizeOrderRef("ss-abc1234567"), "SS-ABC1234567");
    assert.equal(normalizeOrderRef("  SS ABC1234567 "), "SS-ABC1234567");
    assert.equal(normalizeOrderRef("abc1234567"), "SS-ABC1234567");
  });

  it("rejects anything that is not a store order number", () => {
    assert.equal(normalizeOrderRef(""), null);
    assert.equal(normalizeOrderRef("SS-ABC123"), null);
    assert.equal(normalizeOrderRef("SS-ABC12345678"), null);
    assert.equal(normalizeOrderRef("SS-XYZ1234567"), null);
    assert.equal(normalizeOrderRef("SS-ABC1234567%"), "SS-ABC1234567");
    assert.equal(normalizeOrderRef(null), null);
    assert.equal(normalizeOrderRef(12345), null);
  });
});

describe("phone match between checkout and lookup", () => {
  it("treats local, international and formatted numbers as the same phone", () => {
    const stored = israelPhoneLocal("0541234567");
    assert.equal(stored, "0541234567");
    for (const typed of ["054-123-4567", "+972 54 123 4567", "972541234567", "541234567"]) {
      assert.equal(israelPhoneLocal(typed), stored, typed);
    }
  });

  it("does not match a different or invalid phone", () => {
    assert.notEqual(israelPhoneLocal("0541234568"), israelPhoneLocal("0541234567"));
    assert.equal(israelPhoneLocal("021234567"), null);
    assert.equal(israelPhoneLocal("123"), null);
    assert.equal(israelPhoneLocal(""), null);
  });
});

describe("rate limit", () => {
  it("allows the limit, blocks the next attempt and resets after the window", () => {
    const allow = createRateLimiter(3, 1000);
    assert.equal(allow("ip", 0), true);
    assert.equal(allow("ip", 10), true);
    assert.equal(allow("ip", 20), true);
    assert.equal(allow("ip", 30), false);
    assert.equal(allow("other", 30), true);
    assert.equal(allow("ip", 1001), true);
  });
});

describe("guest order SQL", () => {
  it("lets an order exist without an account and stores the buyer on it", () => {
    assert.match(migration, /alter table orders alter column user_id drop not null/);
    assert.match(migration, /add column if not exists customer_name text/);
    assert.match(guestFunction, /v_order_id, null, v_order_ref/);
    assert.match(guestFunction, /v_customer_name, v_customer_phone/);
  });

  it("never gives a guest the first-order discount", () => {
    assert.doesNotMatch(guestFunction, /\* 15 \/ 100/);
    assert.match(guestFunction, /v_gross, 0, 0, v_shipping_method/);
  });

  it("prices items exactly like the account checkout", () => {
    assert.match(guestFunction, /case when p\.store_discount then v_global else 0 end/);
    assert.match(guestFunction, /stacked_unit_price\(\s*p\.price,\s*p\.original_price,/);
    assert.match(guestFunction, /p\.status not in \('sold', 'reserved', 'draft'\)/);
    assert.match(guestFunction, /p\.publish_at is null or p\.publish_at <= now\(\)/);
  });

  it("can only be called by the server, not by a browser session", () => {
    assert.match(guestFunction, /from public, anon, authenticated/);
    assert.match(guestFunction, /to service_role;/);
    assert.doesNotMatch(guestFunction, /to authenticated/);
  });

  it("is also in the full setup script", () => {
    const setup = readFileSync(new URL("../supabase/setup.sql", import.meta.url), "utf8");
    assert.match(setup, /create or replace function public\.create_guest_checkout_order/);
    assert.match(setup, /alter table orders alter column user_id drop not null/);
  });
});

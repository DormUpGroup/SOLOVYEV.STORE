import assert from "node:assert/strict";
import test from "node:test";
import { withLastGood } from "../lib/last-good.ts";

const quiet = () => {
  const original = console.error;
  console.error = () => {};
  return () => { console.error = original; };
};

test("returns the loaded value", async () => {
  const get = withLastGood("t", async () => [1, 2], []);
  assert.deepEqual(await get(), [1, 2]);
});

test("serves last good value when a later read fails", async () => {
  let fail = false;
  const get = withLastGood("t", async () => {
    if (fail) throw new Error("db down");
    return [1, 2, 3];
  }, []);
  assert.deepEqual(await get(), [1, 2, 3]);
  fail = true;
  const restore = quiet();
  try {
    assert.deepEqual(await get(), [1, 2, 3]);
  } finally {
    restore();
  }
});

test("returns empty value when nothing has loaded yet, then recovers", async () => {
  let fail = true;
  const get = withLastGood("t", async () => {
    if (fail) throw new Error("db down");
    return ["ok"];
  }, []);
  const restore = quiet();
  try {
    assert.deepEqual(await get(), []);
  } finally {
    restore();
  }
  fail = false;
  assert.deepEqual(await get(), ["ok"]);
});

test("a legitimately empty catalog replaces the last good copy", async () => {
  let items = ["a"];
  const get = withLastGood("t", async () => items, []);
  await get();
  items = [];
  assert.deepEqual(await get(), []);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  isScheduledPublication,
  isValidPublicationTime,
  parseLocalPublicationInput,
  toLocalPublicationInput,
} from "../lib/product-publication.ts";

test("a product becomes eligible at its exact scheduled time", () => {
  const time = "2030-01-15T17:00:00.000Z";
  const now = Date.parse(time);
  assert.equal(isScheduledPublication(time, now - 1), true);
  assert.equal(isScheduledPublication(time, now), false);
  assert.equal(isScheduledPublication(time, now + 1), false);
  assert.equal(isScheduledPublication(null, now), false);
  assert.equal(isScheduledPublication(undefined, now), false);
});

test("publication changes accept a future UTC timestamp or an explicit null", () => {
  const now = Date.parse("2030-01-15T17:00:00.000Z");
  assert.equal(isValidPublicationTime("2030-01-15T17:30:00.000Z", now), true);
  assert.equal(isValidPublicationTime(null, now), true);
  for (const invalid of [undefined, 0, "2030-01-15T18:00", "2030-02-31T17:30:00.000Z",
    "2030-01-15T17:00:00.000Z", "2030-01-15T16:30:00.000Z"]) {
    assert.equal(isValidPublicationTime(invalid, now), false);
  }
});

test("the browser displays local time, stores UTC, and rejects a skipped DST time", () => {
  const previous = process.env.TZ;
  process.env.TZ = "Europe/Rome";
  try {
    assert.equal(parseLocalPublicationInput("2030-01-15T18:00"), "2030-01-15T17:00:00.000Z");
    assert.equal(parseLocalPublicationInput("2030-06-15T18:00"), "2030-06-15T16:00:00.000Z");
    assert.equal(toLocalPublicationInput("2030-03-31T01:30:00.000Z"), "2030-03-31T03:30");
    assert.equal(parseLocalPublicationInput("2030-03-31T02:30"), null);
    assert.equal(parseLocalPublicationInput("2030-02-31T18:00"), null);
    assert.equal(parseLocalPublicationInput(""), null);
  } finally {
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
  }
});

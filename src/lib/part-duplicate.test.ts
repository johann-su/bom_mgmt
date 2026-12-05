import { test } from "node:test";
import assert from "node:assert/strict";
import { duplicatePart, type PartRow } from "@/lib/part-duplicate";

// The case "Duplicate" is for: entering WAGO 221-613 next to the 221-612.
const WAGO_221_612: PartRow = {
  id: "8f6c1a52-0000-4000-8000-000000000001",
  name: "Wago 2 Pin",
  description: "Lever nut, 2-conductor",
  categoryId: "8f6c1a52-0000-4000-8000-0000000000c0",
  manufacturer: "Wago",
  mpn: "221-612",
  unit: "pcs",
  tracking: "level",
  minStock: 10,
  orderUrls: ["https://www.reichelt.de/de/de/shop/produkt/wago_221-612-149806"],
  orderOffers: [
    {
      url: "https://www.reichelt.de/de/de/shop/produkt/wago_221-612-149806",
      checkedAt: "2026-11-30T10:00:00.000Z",
    } as PartRow["orderOffers"][number],
  ],
  icon: "connector/faces/wago",
  attributes: [
    { key: "Rated voltage (EN 60664)", value: "450 V" },
    { key: "Dimensions (W×H×D)", value: "16 × 10.1 × 21.1 mm" },
  ],
  generic: null,
  notes: "Use with the 221-500 mounting carrier",
  createdBy: "user-1",
  createdAt: new Date("2026-11-01T00:00:00Z"),
  updatedAt: new Date("2026-11-02T00:00:00Z"),
};

test("a duplicate starts with what siblings in a series share", () => {
  const { values } = duplicatePart(WAGO_221_612);
  assert.deepEqual(values, {
    name: "Wago 2 Pin",
    description: "Lever nut, 2-conductor",
    categoryId: WAGO_221_612.categoryId,
    manufacturer: "Wago",
    unit: "pcs",
    tracking: "level",
    minStock: 10,
    icon: "connector/faces/wago",
    attributes: WAGO_221_612.attributes,
    generic: null,
    notes: "Use with the 221-500 mounting carrier",
  });
});

test("the MPN and order links start empty: imports and label scans match on them, Order buys from them", () => {
  const { values } = duplicatePart(WAGO_221_612);
  assert.equal(Object.hasOwn(values, "mpn"), false);
  assert.equal(Object.hasOwn(values, "orderUrls"), false);
});

test("the original's record keeping never carries over: id, price checks, author, timestamps", () => {
  const { values } = duplicatePart(WAGO_221_612);
  for (const field of ["id", "orderOffers", "createdBy", "createdAt", "updatedAt"]) {
    assert.equal(Object.hasOwn(values, field), false, field);
  }
});

test("name, description and specs are provisional: Fill from link may replace them until edited", () => {
  // Manufacturer is shared by the series and stays the user's spelling.
  assert.deepEqual(duplicatePart(WAGO_221_612).provisional, {
    name: "Wago 2 Pin",
    description: "Lever nut, 2-conductor",
    attributes: WAGO_221_612.attributes,
  });
});

test("a wizard-made part keeps its spec, so the wizard reopens on the original's choice", () => {
  const generic = { family: "connectors", type: "jst-xh", values: { piece: "housing", pins: "3" } };
  assert.deepEqual(duplicatePart({ ...WAGO_221_612, generic }).values.generic, generic);
});

test("editing the copy's specs leaves the original's untouched", () => {
  const { values } = duplicatePart(WAGO_221_612);
  values.attributes[1].value = "20.5 × 10.1 × 21.1 mm";
  assert.equal(WAGO_221_612.attributes[1].value, "16 × 10.1 × 21.1 mm");
});

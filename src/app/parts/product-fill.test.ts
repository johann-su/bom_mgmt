import { test } from "node:test";
import assert from "node:assert/strict";
import { fillable, fillAttributes, shopFiles, suggestCategory } from "@/app/parts/product-fill";
import type { ProductInfo } from "@/lib/product-page";

const CATEGORIES = [
  { id: "ic", name: "ICs" },
  { id: "res", name: "Resistor" },
];

test("an existing category matching any level of the shop's path is picked, most specific first", () => {
  // The user renamed LCSC's leaf to their own "Resistor"; the parent "Resistors" finds it.
  assert.deepEqual(suggestCategory(["Resistors", "Chip Resistor - Surface Mount"], CATEGORIES), { id: "res" });
  assert.deepEqual(suggestCategory(["ICS", "Embedded"], CATEGORIES), { id: "ic" }); // case-insensitive
});

test("with no matching category, the shop's leaf is suggested as a new name", () => {
  assert.deepEqual(suggestCategory(["RF and Wireless", "RF Transceiver Modules and Modems"], CATEGORIES), {
    name: "RF Transceiver Modules and Modems",
  });
  assert.equal(suggestCategory([], CATEGORIES), null);
});

test("shop specs add to the attributes without overwriting what the user typed", () => {
  const filled = fillAttributes(
    [
      { key: "Package", value: "custom" },
      { key: "", value: "" }, // the form's empty starter row
    ],
    [
      { key: "package", value: "SOT-23" },
      { key: "Voltage", value: "3.3V" },
    ],
  );
  assert.deepEqual(filled, {
    attributes: [
      { key: "Package", value: "custom" },
      { key: "Voltage", value: "3.3V" },
    ],
    filled: 1,
  });
});

test("on a duplicated part, a copied spec left alone takes the shop's value; an edited one stays", () => {
  // Duplicated from the 2-pin WAGO 221-612, now filling from the 221-613's page.
  const copied = [
    { key: "Dimensions", value: "16 × 10.1 × 21.1 mm" },
    { key: "Rated voltage", value: "450 V" },
    { key: "Color", value: "orange" },
  ];
  const current = [
    copied[0], // untouched: the 2-pin's, wrong for the 3-pin
    copied[1], // the same in the whole series
    { key: "Color", value: "transparent" }, // the user changed it
  ];
  const shop = [
    { key: "dimensions", value: "20.5 × 10.1 × 21.1 mm" },
    { key: "Rated voltage", value: "450 V" },
    { key: "Color", value: "grey" },
  ];
  assert.deepEqual(fillAttributes(current, shop, copied), {
    attributes: [
      { key: "Dimensions", value: "20.5 × 10.1 × 21.1 mm" }, // the user's key spelling stays
      { key: "Rated voltage", value: "450 V" },
      { key: "Color", value: "transparent" },
    ],
    filled: 1, // an equal value isn't news
  });
});

test("Fill from link sets a text field that is empty or still the duplicated part's, never one the user typed", () => {
  assert.equal(fillable("  "), true);
  assert.equal(fillable("Wago 2 Pin", "Wago 2 Pin"), true); // copied, unchanged
  assert.equal(fillable("Wago 3 Pin", "Wago 2 Pin"), false); // edited after duplicating
  assert.equal(fillable("Wago 2 Pin"), false); // not a duplicate: typed by the user
});

test("shop files are named after the part, photo first so it becomes the thumbnail", () => {
  const product = {
    name: "ESPRESSIF ESP32-WROOM-32E-N4",
    mpn: "ESP32-WROOM-32E-N4",
    image: "https://assets.example/front.jpg",
    datasheet: "https://datasheet.example/abc.pdf",
  } as ProductInfo;
  assert.deepEqual(
    shopFiles(product, "ESP32-WROOM-32E").map((f) => f.name),
    ["ESP32-WROOM-32E", "ESP32-WROOM-32E datasheet"],
  );
  // Without a name typed yet, the MPN names them.
  assert.equal(shopFiles({ ...product, image: "" }, " ")[0].name, "ESP32-WROOM-32E-N4 datasheet");
});

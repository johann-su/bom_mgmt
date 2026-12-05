import { test } from "node:test";
import assert from "node:assert/strict";
import { cheapestOfferUrl, failedOffer, formatPrice, type SupplierOffer } from "@/lib/supplier-offers";

const AT = "2026-12-05T10:00:00.000Z";
const offer = (url: string, price: number | null, currency = "EUR", rest: Partial<SupplierOffer> = {}): SupplierOffer => ({
  url,
  checkedAt: AT,
  price,
  currency,
  availability: "in_stock",
  stock: null,
  ...rest,
});

test("cheapest is the lowest orderable price; a tie goes to the earlier (preferred) link", () => {
  assert.equal(cheapestOfferUrl([offer("a", 0.99), offer("b", 0.69), offer("c", 0.8)]), "b");
  assert.equal(cheapestOfferUrl([offer("a", 0.5), offer("b", 0.5)]), "a");
});

test("out-of-stock offers, failed reads and missing prices don't compete", () => {
  const offers = [
    offer("a", 0.99),
    offer("b", 0.1, "EUR", { availability: "out_of_stock" }),
    failedOffer("c", "The shop refused the request (403)", AT),
    offer("d", null),
    offer("e", 0.89, "EUR", { availability: "on_order" }), // can still be ordered
  ];
  assert.equal(cheapestOfferUrl(offers), "e");
});

test("no winner without two comparable prices: one priced offer, or mixed currencies (not converted)", () => {
  assert.equal(cheapestOfferUrl([offer("a", 0.99), offer("b", null)]), null);
  assert.equal(cheapestOfferUrl([offer("a", 0.99, "EUR"), offer("b", 2.56, "USD")]), null);
  assert.equal(cheapestOfferUrl([offer("a", 0.99, "EUR"), offer("b", 0.5, "")]), null);
});

test("formatPrice keeps distributors' sub-cent precision and survives non-ISO currencies", () => {
  assert.equal(formatPrice(0.99, "EUR"), "€0.99");
  assert.equal(formatPrice(2.5637, "USD"), "$2.5637");
  assert.equal(formatPrice(3, "EUR"), "€3.00");
  assert.equal(formatPrice(0.99, "Euro"), "0.99 Euro");
  assert.equal(formatPrice(0.99, ""), "0.99");
});

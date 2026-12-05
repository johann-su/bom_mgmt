// The last price check of a part's order links (parts.order_offers): one
// entry per link, read from the shop page's schema.org Offer
// (extractOffer in src/lib/product-page.ts). Entries are matched to the
// current order links by URL, so a removed link's entry is simply ignored
// until the next check replaces the list.

import type { Availability, ProductOffer } from "@/lib/product-page";

export type { Availability, ProductOffer };

export type SupplierOffer = ProductOffer & {
  url: string;
  checkedAt: string; // ISO timestamp
  error?: string; // why the page couldn't be read; the offer fields are then empty
};

export const AVAILABILITY_LABEL: Record<Availability, string> = {
  in_stock: "In stock",
  on_order: "On order",
  out_of_stock: "Out of stock",
};

/** A failed read, stored so the card can say why that supplier has no price. */
export function failedOffer(url: string, error: string, checkedAt: string): SupplierOffer {
  return { url, checkedAt, error, price: null, currency: "", availability: null, stock: null };
}

/**
 * The link to buy from for the lowest price, or null when there's nothing to
 * compare. Only offers that can be ordered (not out of stock) take part, and
 * only when there are at least two in one currency — prices in different
 * currencies aren't converted, so a mixed set gets no winner. Pack sizes
 * aren't known: a page's price is per item as sold. Ties go to the earlier
 * (preferred) link.
 */
export function cheapestOfferUrl(offers: SupplierOffer[]): string | null {
  const candidates = offers.filter(
    (o): o is SupplierOffer & { price: number } =>
      !o.error && o.price !== null && o.currency !== "" && o.availability !== "out_of_stock",
  );
  if (candidates.length < 2) return null;
  if (new Set(candidates.map((o) => o.currency)).size > 1) return null;
  return candidates.reduce((best, o) => (o.price < best.price ? o : best)).url;
}

/** "€0.99", "$2.5637" — distributors quote sub-cent prices, so up to 4 decimals. */
export function formatPrice(price: number, currency: string): string {
  const digits = { minimumFractionDigits: 2, maximumFractionDigits: 4 };
  try {
    if (currency) return new Intl.NumberFormat("en", { style: "currency", currency, ...digits }).format(price);
  } catch {
    // Not an ISO code (a shop writing "Euro"): shown as given below.
  }
  return `${price.toLocaleString("en", digits)} ${currency}`.trim();
}

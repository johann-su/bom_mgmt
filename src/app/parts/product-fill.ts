// What "Fill from link" does with a shop's product data beyond plain text
// fields: suggest a category, add specs as attributes, and offer the
// datasheet/photo as files. Pure, so it's unit-tested without React.

import type { PartAttribute } from "@/lib/part-attributes";
import type { ProductInfo } from "@/lib/product-page";

// Shared with the generic-part bulk create; re-exported for the form.
export { suggestCategory, type CategorySuggestion } from "@/lib/category-suggest";

/**
 * Whether "Fill from link" may set a text field: when it's empty, or still
 * holds the value `copied` from the part this one duplicates
 * (src/lib/part-duplicate.ts) — the 2-pin's name is wrong for the 3-pin, and
 * the user hasn't made it theirs yet. Anything typed stays.
 */
export function fillable(current: string, copied?: string): boolean {
  const value = current.trim();
  return !value || (copied !== undefined && value === copied.trim());
}

/**
 * Adds the shop's specs to the attribute rows like the text fields are
 * filled: what the user entered stays (a key they set keeps its value), new
 * keys append, and blank placeholder rows are dropped. A row still holding
 * the value `copied` from a duplicated part takes the shop's value in place,
 * so the 3-pin's dimensions replace the 2-pin's. `filled` counts the shop
 * specs that changed something.
 */
export function fillAttributes(
  current: PartAttribute[],
  shop: PartAttribute[],
  copied: PartAttribute[] = [],
): { attributes: PartAttribute[]; filled: number } {
  const key = (a: PartAttribute) => a.key.trim().toLowerCase();
  const shopValue = new Map<string, string>();
  for (const a of shop) if (!shopValue.has(key(a))) shopValue.set(key(a), a.value);
  const copiedValue = new Map(copied.map((a) => [key(a), a.value.trim()]));
  let replaced = 0;
  const kept = current
    .filter((a) => a.key.trim() || a.value.trim())
    .map((a) => {
      const value = shopValue.get(key(a));
      if (value === undefined || value.trim() === a.value.trim()) return a;
      if (copiedValue.get(key(a)) !== a.value.trim()) return a;
      replaced++;
      return { ...a, value };
    });
  const taken = new Set(kept.map(key));
  const added = shop.filter((a) => !taken.has(key(a)));
  return { attributes: [...kept, ...added], filled: replaced + added.length };
}

export type ShopFile = { url: string; name: string; label: string };

/**
 * The shop's files worth attaching, named after the part. The photo goes
 * first: the first image becomes the part's thumbnail.
 */
export function shopFiles(product: ProductInfo, partName: string): ShopFile[] {
  const base = partName.trim() || product.mpn || product.name || "part";
  const out: ShopFile[] = [];
  if (product.image) out.push({ url: product.image, name: base, label: "Product photo" });
  if (product.datasheet) out.push({ url: product.datasheet, name: `${base} datasheet`, label: "Datasheet" });
  return out;
}

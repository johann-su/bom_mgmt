// "Duplicate" on a part: what a new part starts with when it is entered as a
// sibling of an existing one (WAGO 221-613 after 221-612), so what the two
// share isn't typed twice. A copied identifier is worse than an empty one —
// it fails silently and much later — so every column of `parts` declares its
// policy below; FIELD_POLICY must name each column, and adding one fails the
// typecheck until it does.
//
// Not columns, so not listed: stock, movements and BOM usage are never
// copied; files are offered on the new part's form, unticked, and copied
// under new storage keys only if picked (copyStoredFiles in part-files.ts).

import type { parts } from "@/db/schema";

export type PartRow = typeof parts.$inferSelect;

/**
 * - copy: the new part starts with the original's value.
 * - provisional: copied, but likely to differ per variant, so "Fill from
 *   link" may still replace it while the user hasn't changed it (fillable
 *   and fillAttributes in src/app/parts/product-fill.ts).
 * - clear: identifies the original. Starts empty.
 * - never: bookkeeping of the original record.
 */
export type FieldPolicy = "copy" | "provisional" | "clear" | "never";

export const FIELD_POLICY = {
  id: "never",
  // A sibling's name mostly differs in a digit; the form flags it while it
  // still equals the original's.
  name: "provisional",
  description: "provisional", // often names the variant ("2-conductor")
  categoryId: "copy",
  // Shared by a series. Not provisional: a shop's spelling ("WAGO GmbH &
  // Co. KG") would replace the one the user settled on.
  manufacturer: "copy",
  // BOM and CSV imports and label scans match parts by MPN (first match
  // wins; the column isn't unique), so a copied one would send them to
  // whichever of the two comes first.
  mpn: "clear",
  unit: "copy",
  tracking: "copy",
  minStock: "copy",
  // The original's product pages: Order would buy the wrong item, and label
  // scans also match supplier part numbers inside these links.
  orderUrls: "clear",
  orderOffers: "never", // price checks of those links
  icon: "copy",
  // Series specs (AWG, rated voltage) carry over; per key, a variant's own
  // (dimensions) can still be replaced from the new part's shop page.
  attributes: "provisional",
  // The wizard reopens on the original's choice, where another size (or
  // several at once) regenerates name, designation and specs consistently.
  generic: "copy",
  notes: "copy",
  createdBy: "never",
  createdAt: "never",
  updatedAt: "never",
} as const satisfies Record<keyof PartRow, FieldPolicy>;

type Policy = typeof FIELD_POLICY;
type FieldsWith<P extends FieldPolicy> = {
  [K in keyof Policy]: Policy[K] extends P ? K : never;
}[keyof Policy];

/** What the new part's form starts with; fields left out start empty. */
export type DuplicateValues = Pick<PartRow, FieldsWith<"copy" | "provisional">>;
/** The copied values "Fill from link" may still replace while unchanged. */
export type ProvisionalValues = Pick<PartRow, FieldsWith<"provisional">>;

export function duplicatePart(source: PartRow): {
  values: DuplicateValues;
  provisional: ProvisionalValues;
} {
  const pick = (policies: readonly FieldPolicy[]) =>
    Object.fromEntries(
      (Object.keys(FIELD_POLICY) as (keyof Policy)[])
        .filter((field) => policies.includes(FIELD_POLICY[field]))
        .map((field) => [field, structuredClone(source[field])]),
    );
  return {
    values: pick(["copy", "provisional"]) as DuplicateValues,
    provisional: pick(["provisional"]) as ProvisionalValues,
  };
}

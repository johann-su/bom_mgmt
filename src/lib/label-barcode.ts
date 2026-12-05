// Parses the 2D barcode on a distributor's component bag, for "scan label".
//
// DigiKey, Mouser, Farnell, TME and others print ECIA EIGP 114 labels: an
// ISO/IEC 15434 envelope ("[)>" RS "06" GS … RS EOT) of fields, each led by
// an ANSI MH10.8.2 data identifier — "1P" manufacturer part number, "Q"
// quantity, "K" purchase order, … LCSC prints its own brace format instead:
// {pbn:…,on:…,pc:C2040,pm:RP2040,qty:10,…}.
//
// Scanners in keyboard mode often can't type the GS/RS/EOT control
// characters; many can be set to send a stand-in ("{GS}", "^]", "␝"), which
// is accepted too.

export type ScannedLabel = {
  supplier: "DigiKey" | "Mouser" | "LCSC" | "";
  mpn: string;
  manufacturer: string;
  supplierPartNumber: string; // DigiKey's 30P, LCSC's C-number
  customerPartNumber: string; // P: your reference, or the distributor's PN
  quantity: number | null;
  purchaseOrder: string; // K
  salesOrder: string; // 1K / LCSC "on"
  lot: string;
  dateCode: string;
  countryOfOrigin: string;
  orderUrl: string; // where to reorder, derived from the supplier PN; "" if unknown
};

const GS = "\x1d";
const RS = "\x1e";
const EOT = "\x04";

const STAND_INS: [RegExp, string][] = [
  [/\{GS\}|<GS>|\[GS\]|␝|\^\]/g, GS],
  [/\{RS\}|<RS>|\[RS\]|␞|\^\^/g, RS],
  [/\{EOT\}|<EOT>|\[EOT\]|␄|\^D/g, EOT],
];

/** Null when the text is neither an EIGP 114 nor an LCSC label. */
export function parseLabelBarcode(raw: string): ScannedLabel | null {
  let text = raw.trim();
  for (const [pattern, char] of STAND_INS) text = text.replace(pattern, char);
  if (text.includes("[)>")) return parseEigp114(text);
  if (/^\{[\s\S]*\bp[cm]:/.test(text)) return parseLcsc(text);
  return null;
}

function empty(): ScannedLabel {
  return {
    supplier: "",
    mpn: "",
    manufacturer: "",
    supplierPartNumber: "",
    customerPartNumber: "",
    quantity: null,
    purchaseOrder: "",
    salesOrder: "",
    lot: "",
    dateCode: "",
    countryOfOrigin: "",
    orderUrl: "",
  };
}

function parseEigp114(text: string): ScannedLabel | null {
  // Mouser prints a stray ">" before the header; anything before "[)>" goes.
  const body = text.slice(text.indexOf("[)>") + 3);
  // Format "06" (data identifiers) follows the RS; without any GS the
  // fields can't be told apart.
  const match = body.match(/^\x1e?06\x1d([\s\S]*)$/);
  if (!match) return null;
  const fields = new Map<string, string>();
  for (const field of match[1].split(GS)) {
    // A data identifier is up to three digits and one letter: "Q", "1P", "30P".
    const m = field.replace(/[\x1e\x04]+$/, "").match(/^(\d{0,3}[A-Z])([\s\S]*)$/);
    if (m && !fields.has(m[1])) fields.set(m[1], m[2].trim());
  }
  const get = (di: string) => fields.get(di) ?? "";

  const label = empty();
  label.mpn = get("1P");
  label.customerPartNumber = get("P");
  label.supplierPartNumber = get("30P");
  label.manufacturer = get("1V");
  label.purchaseOrder = get("K");
  label.salesOrder = get("1K");
  label.lot = get("1T");
  label.dateCode = get("9D") || get("10D");
  label.countryOfOrigin = get("4L");
  label.quantity = toQuantity(get("Q"));
  // DigiKey alone uses 30P (its own part number) and the 11Z–13Z pick-list
  // fields; Mouser numbers order lines with 14K.
  if (fields.has("30P") || fields.has("11Z")) label.supplier = "DigiKey";
  else if (fields.has("14K")) label.supplier = "Mouser";

  if (label.supplier === "DigiKey" && label.supplierPartNumber) {
    label.orderUrl = `https://www.digikey.com/en/products/result?keywords=${encodeURIComponent(label.supplierPartNumber)}`;
  } else if (label.supplier === "Mouser" && label.mpn) {
    label.orderUrl = `https://www.mouser.com/c/?q=${encodeURIComponent(label.mpn)}`;
  }
  return label.mpn || label.customerPartNumber || label.supplierPartNumber ? label : null;
}

function parseLcsc(text: string): ScannedLabel | null {
  const fields = new Map<string, string>();
  // Split only at ",key:" so a comma inside a value survives.
  for (const pair of text.replace(/^\{|\}$/g, "").split(/,(?=[a-z]+:)/)) {
    const colon = pair.indexOf(":");
    if (colon > 0) fields.set(pair.slice(0, colon).trim(), pair.slice(colon + 1).trim());
  }
  const get = (key: string) => {
    const value = fields.get(key) ?? "";
    return value === "null" ? "" : value;
  };
  const label = empty();
  label.supplier = "LCSC";
  label.mpn = get("pm");
  label.supplierPartNumber = get("pc");
  label.salesOrder = get("on");
  label.quantity = toQuantity(get("qty"));
  if (/^C\d+$/i.test(label.supplierPartNumber)) {
    label.orderUrl = `https://www.lcsc.com/product-detail/${label.supplierPartNumber.toUpperCase()}.html`;
  }
  return label.mpn || label.supplierPartNumber ? label : null;
}

function toQuantity(value: string): number | null {
  return /^\d+$/.test(value) ? Number(value) : null;
}

// --- Plain codes ------------------------------------------------------------
//
// Most product packaging carries no structured label, only one identifier in
// a 1D code: a Bambu Lab filament box has Code 128 "6977252426954" (a GTIN,
// not GS1-128, so no lot or weight), and a Seeed Studio tub has Code 128
// "101991421" (Seeed's SKU, which distributors list as the MPN). Material,
// colour, weight and so on are only printed, and fixed per product, so the
// identifier is all a scan needs to find the part.

/** A code no label parser understood: a product's EAN/UPC, a maker's SKU, … */
export type PlainCode = { code: string; gtin: boolean };

/** Null for text that can't be a product identifier: empty, a URL, too long. */
export function parsePlainCode(raw: string): PlainCode | null {
  const code = raw.trim();
  // Identifiers are short. A URL (Bambu's box QR is a marketing redirect)
  // identifies no product, and control characters mean a label scanned badly.
  if (!code || code.length > 64 || /[\x00-\x1f\x7f]/.test(code)) return null;
  if (/^[a-z][a-z\d+.-]*:\/\//i.test(code)) return null;
  return { code, gtin: isGtin(code) };
}

/** EAN-8, UPC-A, EAN-13 or GTIN-14 with a valid GS1 check digit. */
export function isGtin(code: string): boolean {
  if (!/^(\d{8}|\d{12,14})$/.test(code)) return false;
  const digits = [...code].map(Number);
  const check = digits.pop();
  // Weights alternate 3, 1, 3, … from the digit next to the check digit.
  const sum = digits.reverse().reduce((total, d, i) => total + d * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === check;
}

/** How long the camera keeps looking for a bag's 2D label before settling for a 1D code. */
export const PLAIN_CODE_DELAY_MS = 1000;

/**
 * Which of the codes in a camera frame to act on, or null to keep looking.
 * Distributor bags print 1D codes (quantity, PO, line number) next to their
 * 2D label, so a label wins whenever one is in view. Any other code is taken
 * only after codes have been in view for PLAIN_CODE_DELAY_MS, which gives the
 * 2D code time to decode.
 */
export function pickLabelCode(codes: string[], msInView: number): string | null {
  const label = codes.find((code) => parseLabelBarcode(code));
  if (label) return label;
  return msInView >= PLAIN_CODE_DELAY_MS ? (codes[0] ?? null) : null;
}

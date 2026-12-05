import { test } from "node:test";
import assert from "node:assert/strict";
import { isGtin, parseLabelBarcode, parsePlainCode, pickLabelCode, PLAIN_CODE_DELAY_MS } from "@/lib/label-barcode";

const GS = "\x1d";
const RS = "\x1e";
const EOT = "\x04";

// A DigiKey bag: P = DigiKey PN (no customer reference given), 1P = MPN,
// 30P = DigiKey PN, Q = quantity, 11Z–13Z pick-list fields.
const DIGIKEY =
  `[)>${RS}06${GS}P296-1411-5-ND${GS}1PNE555P${GS}30P296-1411-5-ND${GS}K${GS}1K12345678` +
  `${GS}10K13579${GS}9D2240${GS}1TA1B2C3${GS}4LMY${GS}Q25${GS}11ZPICK${GS}12Z1234567${GS}13Z999999${RS}${EOT}`;

test("DigiKey EIGP 114 label: MPN, quantity, sales order and a reorder link", () => {
  const label = parseLabelBarcode(DIGIKEY);
  assert.ok(label);
  assert.equal(label.supplier, "DigiKey");
  assert.equal(label.mpn, "NE555P");
  assert.equal(label.supplierPartNumber, "296-1411-5-ND");
  assert.equal(label.quantity, 25);
  assert.equal(label.salesOrder, "12345678");
  assert.equal(label.purchaseOrder, "", "an empty K field stays empty");
  assert.equal(label.countryOfOrigin, "MY");
  assert.match(label.orderUrl, /^https:\/\/www\.digikey\.com\/.*296-1411-5-ND/);
});

test("data identifiers split at the last leading letter: 'PRP2040' is P + RP2040", () => {
  const label = parseLabelBarcode(`[)>${RS}06${GS}PRP2040${GS}1PRP2040${GS}Q7${RS}${EOT}`);
  assert.equal(label?.customerPartNumber, "RP2040");
  assert.equal(label?.mpn, "RP2040");
});

test("Mouser's stray leading '>' is ignored and 14K marks the label as Mouser's", () => {
  const label = parseLabelBarcode(`>[)>${RS}06${GS}KPO-77${GS}14K001${GS}1PLM317T${GS}Q100${GS}1VTexas Instruments${RS}${EOT}`);
  assert.equal(label?.supplier, "Mouser");
  assert.equal(label?.purchaseOrder, "PO-77");
  assert.equal(label?.manufacturer, "Texas Instruments");
  assert.equal(label?.quantity, 100);
});

test("scanner stand-ins for the control characters ({GS}, ^], ␝) are understood", () => {
  for (const [gs, rs] of [
    ["{GS}", "{RS}"],
    ["^]", "^^"],
    ["␝", "␞"],
  ]) {
    const label = parseLabelBarcode(`[)>${rs}06${gs}1PNE555P${gs}Q5${rs}`);
    assert.equal(label?.mpn, "NE555P", gs);
    assert.equal(label?.quantity, 5, gs);
  }
});

test("a label whose separators were dropped by the scanner is rejected, not misread", () => {
  assert.equal(parseLabelBarcode("[)>061PNE555PQ5"), null);
});

test("LCSC brace format: pm = MPN, pc = LCSC number → product page link", () => {
  const label = parseLabelBarcode(
    "{pbn:PICK2207250052,on:WM2207250103,pc:C2040,pm:RP2040,qty:10,mc:,cc:1,pdi:66542587,hp:null,wc:JS}",
  );
  assert.ok(label);
  assert.equal(label.supplier, "LCSC");
  assert.equal(label.mpn, "RP2040");
  assert.equal(label.quantity, 10);
  assert.equal(label.salesOrder, "WM2207250103");
  assert.equal(label.orderUrl, "https://www.lcsc.com/product-detail/C2040.html");
});

test("anything else — a plain 1D code, a URL — is not a supplier label", () => {
  assert.equal(parseLabelBarcode("NE555P"), null);
  assert.equal(parseLabelBarcode("https://example.com"), null);
});

// Values read from real packaging (issue #8). Both are a lone identifier in
// Code 128; everything else on the box is only printed.
const BAMBU_BOX = "6977252426954"; // Bambu Lab PLA Basic refill: a GTIN-13
const SEEED_TUB = "101991421"; // Seeed Studio XIAO nRF54L15: Seeed's SKU

test("a product's 1D code is a plain code; a valid GTIN is flagged as one", () => {
  assert.deepEqual(parsePlainCode(BAMBU_BOX), { code: BAMBU_BOX, gtin: true });
  assert.deepEqual(parsePlainCode(` ${SEEED_TUB}\n`), { code: SEEED_TUB, gtin: false });
});

test("GTIN check digit: EAN-8, UPC-A, EAN-13 and GTIN-14 pass, a wrong check digit or length fails", () => {
  for (const code of ["96385074", "036000291452", BAMBU_BOX, "00012345600012"]) assert.ok(isGtin(code), code);
  // One digit off is the typo the check digit exists to catch.
  assert.equal(isGtin("6977252426955"), false);
  // 9 digits: no GTIN has this length, whatever its last digit.
  assert.equal(isGtin(SEEED_TUB), false);
});

test("URLs and garbled reads are not plain codes", () => {
  // Bambu's box QR: a marketing redirect that names no product.
  assert.equal(parsePlainCode("https://e.bambulab.com/t?c=SmY5wwk01KbzL4RN"), null);
  assert.equal(parsePlainCode("   "), null);
  assert.equal(parsePlainCode("[)>\x1e061PNE555P"), null, "an EIGP label that failed to parse");
  assert.equal(parsePlainCode("X".repeat(65)), null);
});

const MOUSER_LABEL = `>[)>${RS}06${GS}KPO-77${GS}14K001${GS}1PLM317T${GS}Q100${RS}${EOT}`;

test("camera: a bag's 2D label beats the 1D codes printed beside it", () => {
  assert.equal(pickLabelCode(["100", MOUSER_LABEL], 0), MOUSER_LABEL);
  assert.equal(pickLabelCode(["100", MOUSER_LABEL], 5000), MOUSER_LABEL);
});

test("camera: a lone 1D code is taken only once the 2D label had time to decode", () => {
  assert.equal(pickLabelCode([BAMBU_BOX], 0), null);
  assert.equal(pickLabelCode([BAMBU_BOX], PLAIN_CODE_DELAY_MS), BAMBU_BOX);
  assert.equal(pickLabelCode([], PLAIN_CODE_DELAY_MS), null);
});

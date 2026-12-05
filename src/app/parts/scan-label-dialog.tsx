"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Camera, PackagePlus, ScanBarcode } from "lucide-react";
import type { LocationOption } from "@/lib/location-tree";
import {
  parseLabelBarcode,
  parsePlainCode,
  pickLabelCode,
  type PlainCode,
  type ScannedLabel,
} from "@/lib/label-barcode";
import { resolveScannedLocation } from "@/lib/location-scan";
import { canUseCamera } from "@/lib/barcode-detector";
import { CameraScanner } from "@/components/camera-scanner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { fromPickerValue } from "@/lib/stock";
import { LocationPicker } from "@/components/location-picker";
import { findPartByLabel } from "./actions";
import { changeStock } from "./stock-actions";

// Distributor bag labels are Data Matrix (EIGP 114) or QR (LCSC); product
// packaging carries an EAN/UPC or a maker's SKU in Code 128. Code 39 stays
// out: it has no check digit, so a blurry frame can misread as one.
const LABEL_FORMATS = ["data_matrix", "qr_code", "code_128", "ean_13", "ean_8", "upc_a", "upc_e"];

type Match = { id: string; name: string; unit: string; mpn: string } | null;

// A distributor's label (parsed), or any other code as a plain identifier.
type Scan = { kind: "label"; label: ScannedLabel } | { kind: "code"; code: PlainCode };

// Scan a distributor bag label (DigiKey, Mouser, LCSC, …) or a product's own
// barcode → book the received quantity onto the matching part, or start a new
// part prefilled from the label. After booking it's ready for the next bag.
// A location's label sets where the stock goes.
export function ScanLabelDialog({ locations }: { locations: LocationOption[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [raw, setRaw] = useState("");
  const [scan, setScan] = useState<Scan | null>(null);
  const [match, setMatch] = useState<Match>(null);
  const [locationId, setLocationId] = useState<string | null>(null);
  const [quantity, setQuantity] = useState("");
  const [camera, setCamera] = useState(false);
  const [pending, startTransition] = useTransition();

  function reset() {
    setRaw("");
    setScan(null);
    setMatch(null);
    setQuantity("");
  }

  function handleScan(text: string) {
    const label = parseLabelBarcode(text);
    const location = label ? null : resolveScannedLocation(locations, text);
    if (location) {
      setLocationId(location.id);
      toast.success(`Stock goes into ${location.name ? `${location.code} · ${location.name}` : location.code}`);
      setRaw("");
      return;
    }
    const code = label ? null : parsePlainCode(text);
    const scanned: Scan | null = label ? { kind: "label", label } : code ? { kind: "code", code } : null;
    if (!scanned) {
      toast.error("Not a product code or supplier label — or the scanner dropped its separators");
      setRaw("");
      return;
    }
    startTransition(async () => {
      // A plain code is tried as an MPN (Seeed prints its SKU, which
      // distributors use as the MPN) and as a shop's article number.
      const result = await findPartByLabel(
        scanned.kind === "label"
          ? { mpn: scanned.label.mpn, supplierPartNumber: scanned.label.supplierPartNumber }
          : { mpn: scanned.code.code, supplierPartNumber: scanned.code.code },
      );
      if (result.error) {
        toast.error(result.error);
        return;
      }
      setScan(scanned);
      setMatch(result.part ?? null);
      setQuantity(scanned.kind === "label" && scanned.label.quantity !== null ? String(scanned.label.quantity) : "");
    });
  }

  function book() {
    if (!scan || !match || !locationId) return;
    startTransition(async () => {
      const result = await changeStock({
        partId: match.id,
        locationId: fromPickerValue(locationId),
        mode: "add",
        quantity,
        note: bookingNote(scan),
      });
      if (result.error) {
        toast.error(result.error);
        return;
      }
      toast.success(`Added ${quantity} ${match.unit} of ${match.name}`);
      reset(); // keep the location: the next bag usually goes to the same place
      router.refresh();
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          reset();
          setCamera(false);
        }
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline">
          <ScanBarcode className="size-4" />
          Scan label
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Scan a label</DialogTitle>
          <DialogDescription>
            The 2D code on DigiKey, Mouser, LCSC and other distributor bags, or a product&apos;s own
            barcode. Use a scanner (focus the field below) or the camera.
          </DialogDescription>
        </DialogHeader>

        {!scan ? (
          <div className="grid gap-3">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (raw.trim()) handleScan(raw);
              }}
            >
              <Input
                autoFocus
                value={raw}
                onChange={(e) => setRaw(e.target.value)}
                onKeyDown={(e) => {
                  const sep = controlCharFor(e);
                  if (sep) {
                    e.preventDefault();
                    setRaw((prev) => prev + sep);
                  }
                }}
                placeholder="Scan now…"
                aria-label="Scanned label"
                className="font-mono"
                disabled={pending}
              />
            </form>
            {camera ? (
              <CameraScanner
                formats={LABEL_FORMATS}
                pick={pickLabelCode}
                onResult={(text) => {
                  setCamera(false);
                  handleScan(text);
                }}
                onError={(message) => {
                  setCamera(false);
                  toast.error(message);
                }}
              />
            ) : (
              canUseCamera() && (
                <Button variant="outline" onClick={() => setCamera(true)}>
                  <Camera className="size-4" />
                  Use camera
                </Button>
              )
            )}
          </div>
        ) : (
          <div className="grid gap-4 text-sm">
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
              {scan.kind === "label" ? (
                <>
                  {scan.label.supplier && <Field label="Supplier" value={scan.label.supplier} />}
                  <Field label="MPN" value={scan.label.mpn} mono />
                  {scan.label.supplierPartNumber && (
                    <Field label="Supplier PN" value={scan.label.supplierPartNumber} mono />
                  )}
                  {scan.label.manufacturer && <Field label="Manufacturer" value={scan.label.manufacturer} />}
                  {scan.label.purchaseOrder && <Field label="PO" value={scan.label.purchaseOrder} />}
                </>
              ) : (
                <Field label={scan.code.gtin ? "EAN/UPC" : "Code"} value={scan.code.code} mono />
              )}
            </dl>
            {match ? (
              <>
                <p>
                  Part:{" "}
                  <Link href={`/parts/${match.id}`} className="font-medium underline">
                    {match.name}
                  </Link>
                </p>
                <div className="grid gap-3 sm:grid-cols-[1fr_8rem]">
                  <div className="grid gap-2">
                    <Label>Put into</Label>
                    <LocationPicker
                      locations={locations}
                      value={locationId}
                      onChange={setLocationId}
                      allowUnsorted
                    />
                  </div>
                  <div className="grid gap-2">
                    <Label htmlFor="scan-qty">Quantity</Label>
                    <Input
                      id="scan-qty"
                      type="number"
                      min={1}
                      step={1}
                      value={quantity}
                      onChange={(e) => setQuantity(e.target.value)}
                    />
                  </div>
                </div>
              </>
            ) : (
              <p className="text-muted-foreground">{noMatchText(scan)}</p>
            )}
          </div>
        )}

        {scan && (
          <DialogFooter>
            <Button variant="outline" onClick={reset}>
              Scan another
            </Button>
            {match ? (
              <Button onClick={book} disabled={pending || !locationId || !quantity}>
                {pending ? "Adding…" : "Add to stock"}
              </Button>
            ) : (
              <Button asChild>
                <Link href={newPartHref(scan)}>
                  <PackagePlus className="size-4" />
                  Create part
                </Link>
              </Button>
            )}
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}

function bookingNote(scan: Scan): string {
  if (scan.kind === "code") return `Scanned ${scan.code.gtin ? "EAN/UPC" : "code"} ${scan.code.code}`;
  const { label } = scan;
  return [
    `${label.supplier || "Supplier"} label`,
    label.purchaseOrder && `PO ${label.purchaseOrder}`,
    label.salesOrder && `order ${label.salesOrder}`,
  ]
    .filter(Boolean)
    .join(" · ");
}

function noMatchText(scan: Scan): string {
  if (scan.kind === "label") return "No part with this MPN yet.";
  // Parts have no field for a GTIN, and it isn't an MPN, so nothing stores it.
  if (scan.code.gtin) {
    return "No part found for this EAN/UPC. Parts can't store one, so this scan won't find a part created from here.";
  }
  return (
    "No part has this code as its MPN or in an order link yet. " +
    "Creating one uses it as the MPN, so the next scan finds it."
  );
}

function newPartHref(scan: Scan): string {
  if (scan.kind === "code") {
    return scan.code.gtin ? "/parts/new" : `/parts/new?${new URLSearchParams({ mpn: scan.code.code })}`;
  }
  const { label } = scan;
  return `/parts/new?${new URLSearchParams({
    mpn: label.mpn || label.supplierPartNumber,
    manufacturer: label.manufacturer,
    orderUrl: label.orderUrl,
    ...(label.quantity !== null ? { qty: String(label.quantity) } : {}),
    // Fill the rest (category, specs, datasheet) from the shop page.
    ...(label.orderUrl ? { lookup: "1" } : {}),
  })}`;
}

function Field({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={mono ? "font-mono" : undefined}>{value || "—"}</dd>
    </>
  );
}

// A keyboard-mode scanner "types" the label's separators as Ctrl+] (GS),
// Ctrl+^ (RS) and Ctrl+D (EOT); browsers would drop them (or bookmark the
// page), so they're caught and inserted by hand.
function controlCharFor(e: React.KeyboardEvent): string | null {
  if (!e.ctrlKey || e.altKey || e.metaKey) return null;
  if (e.code === "BracketRight" || e.key === "]") return "\x1d";
  if (e.code === "Digit6" || e.key === "^" || e.key === "6") return "\x1e";
  if (e.code === "KeyD" || e.key.toLowerCase() === "d") return "\x04";
  return null;
}

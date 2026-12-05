import { ShoppingCart } from "lucide-react";
import { formatDateTime } from "@/lib/format";
import { supplierName } from "@/lib/part-input";
import {
  AVAILABILITY_LABEL,
  cheapestOfferUrl,
  formatPrice,
  type Availability,
  type SupplierOffer,
} from "@/lib/supplier-offers";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CheckPricesButton } from "./check-prices-button";

const AVAILABILITY_CLASS: Record<Availability, string> = {
  in_stock: "text-primary",
  on_order: "text-foreground",
  out_of_stock: "text-destructive",
};

/**
 * The part's order links, preferred first, with what the last price check
 * read from each shop page (price, availability, stock).
 */
export function PartSuppliers({
  partId,
  urls,
  offers,
}: {
  partId: string;
  urls: string[];
  offers: SupplierOffer[];
}) {
  const byUrl = new Map(offers.map((o) => [o.url, o]));
  const current = urls.flatMap((url) => byUrl.get(url) ?? []);
  const cheapest = cheapestOfferUrl(current);
  const checkedAt = current.map((o) => o.checkedAt).sort().at(-1);

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle className="text-base">Suppliers</CardTitle>
        <CheckPricesButton partId={partId} />
      </CardHeader>
      <CardContent className="grid gap-3">
        <ul className="grid gap-2.5 text-sm">
          {urls.map((url, index) => {
            const offer = byUrl.get(url);
            const preferred = index === 0 && urls.length > 1;
            const details = offer && (offer.error || offer.availability || offer.stock !== null);
            return (
              <li key={url} className="grid gap-0.5">
                <div className="flex items-center gap-2">
                  <ShoppingCart className="size-4 shrink-0 text-muted-foreground" />
                  <a
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={url}
                    className="flex-1 truncate hover:underline"
                  >
                    {supplierName(url)}
                  </a>
                  {offer?.price != null && (
                    <span className="font-medium tabular-nums">{formatPrice(offer.price, offer.currency)}</span>
                  )}
                </div>
                {(details || preferred || url === cheapest) && (
                  <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 pl-6 text-xs text-muted-foreground">
                    {offer?.error ? (
                      <span className="truncate" title={offer.error}>
                        {offer.error}
                      </span>
                    ) : (
                      <>
                        {offer?.availability && (
                          <span className={cn("font-medium", AVAILABILITY_CLASS[offer.availability])}>
                            {AVAILABILITY_LABEL[offer.availability]}
                          </span>
                        )}
                        {offer?.availability && offer.stock != null && <span aria-hidden>·</span>}
                        {offer?.stock != null && <span>{offer.stock.toLocaleString("en")} available</span>}
                      </>
                    )}
                    {preferred && <Badge variant="secondary">Preferred</Badge>}
                    {url === cheapest && <Badge>Cheapest</Badge>}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        {checkedAt && (
          <p className="text-xs text-muted-foreground">
            Checked {formatDateTime(new Date(checkedAt))} · price per item as sold, shipping excluded
          </p>
        )}
      </CardContent>
    </Card>
  );
}

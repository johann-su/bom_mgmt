import { ChevronDown, ShoppingCart } from "lucide-react";
import { supplierName } from "@/lib/part-input";
import { formatPrice, type SupplierOffer } from "@/lib/supplier-offers";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

/**
 * Opens the preferred (first) supplier; with several order links, a chevron
 * beside it lists every supplier, with the last checked price, so another can
 * be picked without scrolling to the Suppliers card.
 */
export function OrderButton({
  urls,
  offers,
  variant,
}: {
  urls: string[];
  offers: SupplierOffer[];
  variant: "default" | "outline";
}) {
  const [preferred] = urls;
  if (!preferred) return null;
  const many = urls.length > 1;
  const byUrl = new Map(offers.map((o) => [o.url, o]));

  return (
    <div className="flex">
      <Button variant={variant} asChild className={many ? "rounded-r-none" : undefined}>
        <a
          href={preferred}
          target="_blank"
          rel="noopener noreferrer"
          title={`Order from ${supplierName(preferred)}`}
        >
          <ShoppingCart className="size-4" />
          Order
        </a>
      </Button>
      {many && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant={variant}
              size="icon"
              aria-label="Choose supplier"
              // Outline halves share one border; filled halves get a divider.
              className={
                variant === "default"
                  ? "w-7 rounded-l-none border-l-primary-foreground/25"
                  : "w-7 rounded-l-none border-l-0"
              }
            >
              <ChevronDown className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-auto min-w-48">
            {urls.map((url, index) => {
              const offer = byUrl.get(url);
              return (
                <DropdownMenuItem key={url} asChild>
                  <a href={url} target="_blank" rel="noopener noreferrer" title={url}>
                    <ShoppingCart className="text-muted-foreground" />
                    <span className="flex-1 truncate">{supplierName(url)}</span>
                    {index === 0 && <span className="ml-3 text-xs text-muted-foreground">Preferred</span>}
                    {offer?.price != null && (
                      <span className="ml-3 text-xs tabular-nums text-muted-foreground">
                        {formatPrice(offer.price, offer.currency)}
                      </span>
                    )}
                  </a>
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}

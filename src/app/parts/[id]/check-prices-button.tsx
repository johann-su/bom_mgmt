"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { checkOrderOffers } from "../actions";

// Reads every order link's page for its current price; shops can take a few
// seconds each (they're read in parallel), so the button shows it's working.
export function CheckPricesButton({ partId }: { partId: string }) {
  const [pending, startTransition] = useTransition();
  return (
    <Button
      variant="outline"
      size="sm"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          const result = await checkOrderOffers({ partId });
          if (result.error) toast.error(result.error);
          else if (!result.priced) toast.info("None of the shop pages state a price");
          else toast.success(`Found ${result.priced} of ${result.checked} prices`);
        })
      }
    >
      <RefreshCw className={pending ? "animate-spin" : undefined} />
      {pending ? "Checking…" : "Check prices"}
    </Button>
  );
}

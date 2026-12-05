import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { categories, files, parts } from "@/db/schema";
import { requireSession } from "@/lib/auth";
import { loadLocationOptions } from "@/lib/locations";
import { duplicatePart } from "@/lib/part-duplicate";
import { isUuid } from "@/lib/utils";
import { PartForm } from "../part-form";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "New part" };

type SearchParams = Promise<{
  name?: string;
  mpn?: string;
  manufacturer?: string;
  orderUrl?: string;
  qty?: string;
  lookup?: string;
  from?: string;
}>;

// The part a duplicate starts from, with its files to offer for copying.
async function loadOriginal(id: string) {
  if (!isUuid(id)) return null;
  const part = await db.query.parts.findFirst({ where: eq(parts.id, id) });
  if (!part) return null;
  const partFiles = await db
    .select({ id: files.id, filename: files.filename, kind: files.kind, size: files.size })
    .from(files)
    .where(eq(files.partId, id))
    .orderBy(asc(files.position), asc(files.createdAt));
  return { part, files: partFiles };
}

// Query parameters prefill the form — the scan-label dialog links here for a
// part that doesn't exist yet, with lookup=1 to read the shop page right away.
// from=<part id> ("Duplicate", "Create & duplicate") starts from a copy of
// that part instead; src/lib/part-duplicate.ts decides what carries over.
export default async function NewPartPage({ searchParams }: { searchParams: SearchParams }) {
  await requireSession();
  const { name, mpn, manufacturer, orderUrl, qty, lookup, from } = await searchParams;
  const original = from ? await loadOriginal(from) : null;
  if (from && !original) notFound();
  const duplicate = original && duplicatePart(original.part);
  const prefill = {
    name: name ?? mpn ?? "",
    mpn: mpn ?? "",
    manufacturer: manufacturer ?? "",
    orderUrls: orderUrl ? [orderUrl] : [],
    initialQuantity: qty && /^\d+$/.test(qty) ? Number(qty) : undefined,
    ...duplicate?.values,
  };
  const [cats, locations] = await Promise.all([
    db.select({ id: categories.id, name: categories.name }).from(categories).orderBy(asc(categories.name)),
    loadLocationOptions(),
  ]);
  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <div className="mb-6">
        <h1 className="text-3xl font-bold tracking-tight">New part</h1>
        {original && (
          <p className="mt-1 text-sm text-muted-foreground">
            A copy of{" "}
            <Link href={`/parts/${original.part.id}`} className="font-medium text-foreground hover:underline">
              {original.part.name}
            </Link>
            . Its MPN, order links and stock aren&apos;t copied
            {original.files.length > 0 ? "; tick its files below to copy them." : "."}
            {original.part.generic && " For another size, or several at once, use Generic part."}
          </p>
        )}
      </div>
      <PartForm
        // A new ?from= (after "Create & duplicate") is a new form, not this one's state.
        key={original?.part.id ?? "new"}
        prefill={prefill}
        original={
          original && duplicate
            ? {
                id: original.part.id,
                name: original.part.name,
                provisional: duplicate.provisional,
                files: original.files,
              }
            : undefined
        }
        autoLookup={lookup === "1" && prefill.orderUrls.length > 0}
        categories={cats}
        locations={locations}
      />
    </div>
  );
}

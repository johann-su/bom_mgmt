"use server";

import { revalidatePath } from "next/cache";
import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { files, parts } from "@/db/schema";
import { getSession } from "@/lib/auth";
import { genericType } from "@/lib/generic-families";
import { MAX_UPLOAD_BYTES, remoteFilename } from "@/lib/file-kind";
import * as mutations from "@/lib/part-mutations";
import { createGenericParts as createGeneric } from "@/lib/generic-part-mutations";
import { copyStoredFiles, storePartFiles } from "@/lib/part-files";
import { ensureCategories } from "@/lib/part-import";
import { parseOrderUrl } from "@/lib/part-input";
import { fetchProductInfo, fetchProductOffer, fetchRemoteFile } from "@/lib/product-fetch";
import type { ProductInfo } from "@/lib/product-page";
import { failedOffer, type SupplierOffer } from "@/lib/supplier-offers";
import { isUuid } from "@/lib/utils";
import { blobStore } from "@/lib/storage";
import { logger } from "@/lib/logger";

type Result = { error?: string };

// Part writes live in src/lib/part-mutations.ts (shared with the MCP tools);
// these actions add the session check.
const revalidate = mutations.revalidateInventory;

export async function createPart(
  raw: Record<string, unknown> & { initialLocationId?: string | null; initialQuantity?: string },
): Promise<Result & { id?: string }> {
  const session = await getSession();
  if (!session) return { error: "You must be signed in" };
  const resolved = await resolveNewCategory(raw);
  if ("error" in resolved) return resolved;
  return mutations.createPart(session.user.id, resolved.values);
}

// The form sends categoryId "new" plus newCategory (a name, e.g. a shop's
// suggestion the user may have shortened): that category is reused if it
// exists (case-insensitively), else created.
async function resolveNewCategory<T extends Record<string, unknown>>(
  raw: T,
): Promise<{ values: T } | { error: string }> {
  if (raw.categoryId !== "new") return { values: raw };
  const name = String(raw.newCategory ?? "").trim().slice(0, 200);
  if (!name) return { error: "Enter a name for the new category" };
  const ids = await db.transaction((tx) => ensureCategories(tx, [name]));
  revalidatePath("/settings/categories");
  return { values: { ...raw, categoryId: ids.get(name.toLowerCase()) ?? null } };
}

/** The dialog's "Create N parts" (src/lib/generic-part-mutations.ts). */
export async function createGenericParts(input: {
  family: string;
  type: string;
  values: Record<string, string>;
  range: string[];
}): Promise<Result & { created?: number; skipped?: number }> {
  const session = await getSession();
  if (!session) return { error: "You must be signed in" };
  const type = genericType(String(input.family), String(input.type));
  if (!type) return { error: "Unknown part type" };
  const result = await createGeneric(session.user.id, {
    family: String(input.family),
    type,
    values: Object.fromEntries(Object.entries(input.values ?? {}).map(([key, value]) => [key, String(value)])),
    range: Array.isArray(input.range) ? input.range.map(String) : [],
  });
  return { error: result.error, created: result.created?.length, skipped: result.existing?.length };
}

/**
 * Reads the product data (schema.org JSON-LD / OpenGraph) from an order link
 * so the part form can prefill itself. Nothing is stored.
 */
export async function lookupOrderUrl(input: {
  url: string;
}): Promise<Result & { product?: ProductInfo }> {
  if (!(await getSession())) return { error: "You must be signed in" };
  const url = parseOrderUrl(input.url);
  if (!url) return { error: "Enter an http(s) order link first" };
  const result = await fetchProductInfo(url);
  if ("error" in result) {
    logger.info({ url, error: result.error }, "Order link lookup failed");
    return result;
  }
  return result;
}

/**
 * "Check prices": reads each order link's page for its current offer (price,
 * availability, stock) and keeps the results on the part for the Suppliers
 * card. Links are read in parallel; one that fails keeps its error so the
 * card can say why. Not an edit, so updatedAt stays.
 */
export async function checkOrderOffers(input: {
  partId: string;
}): Promise<Result & { checked?: number; priced?: number }> {
  if (!(await getSession())) return { error: "You must be signed in" };
  if (!isUuid(input.partId)) return { error: "Part not found" };
  const part = await db.query.parts.findFirst({
    where: eq(parts.id, input.partId),
    columns: { id: true, orderUrls: true },
  });
  if (!part) return { error: "Part not found" };
  if (part.orderUrls.length === 0) return { error: "The part has no order links" };

  const checkedAt = new Date().toISOString();
  const offers = await Promise.all(
    part.orderUrls.map(async (url): Promise<SupplierOffer> => {
      const result = await fetchProductOffer(url);
      if ("error" in result) {
        logger.info({ url, error: result.error }, "Price check failed");
        return failedOffer(url, result.error, checkedAt);
      }
      return { url, checkedAt, ...result.offer };
    }),
  );
  await db.update(parts).set({ orderOffers: offers }).where(eq(parts.id, part.id));
  revalidatePath(`/parts/${part.id}`);
  return { checked: offers.length, priced: offers.filter((o) => o.price !== null).length };
}

/**
 * Finds the part a scanned bag label is for: by MPN, else by the
 * distributor's part number appearing as a path/query segment of a part's
 * order links (an LCSC "C2040" in …/product-detail/C2040.html).
 */
export async function findPartByLabel(input: {
  mpn: string;
  supplierPartNumber: string;
}): Promise<Result & { part?: { id: string; name: string; unit: string; mpn: string } }> {
  if (!(await getSession())) return { error: "You must be signed in" };
  const columns = { id: true, name: true, unit: true, mpn: true } as const;
  const mpn = input.mpn.trim();
  if (mpn) {
    const part = await db.query.parts.findFirst({
      where: sql`lower(${parts.mpn}) = lower(${mpn})`,
      columns,
    });
    if (part) return { part };
  }
  const spn = input.supplierPartNumber.trim();
  // Only plain part numbers go into the regex below.
  if (/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(spn)) {
    const part = await db.query.parts.findFirst({
      where: sql`exists (select 1 from unnest(${parts.orderUrls}) as u(url) where u.url ~* ${`[/=]${spn}([./?&#]|$)`})`,
      columns,
    });
    if (part) return { part };
  }
  return {};
}

export async function updatePart(raw: Record<string, unknown> & { id: string }): Promise<Result> {
  if (!(await getSession())) return { error: "You must be signed in" };
  const resolved = await resolveNewCategory(raw);
  if ("error" in resolved) return resolved;
  return mutations.updatePart(raw.id, resolved.values);
}

/**
 * Downloads files a shop's product page linked to (datasheet, photo) and
 * attaches them to the part. Each is fetched like the page itself (public
 * addresses only) and kept only if it really is a PDF or image. Files that
 * fail are reported; the others are still attached.
 */
export async function attachShopFiles(input: {
  partId: string;
  files: { url: string; name: string }[];
}): Promise<Result & { attached?: number }> {
  if (!(await getSession())) return { error: "You must be signed in" };
  const part = await db.query.parts.findFirst({ where: eq(parts.id, input.partId), columns: { id: true } });
  if (!part) return { error: "Part not found" };

  const downloads: { name: string; bytes: Uint8Array }[] = [];
  const failed: string[] = [];
  for (const file of input.files.slice(0, 5)) {
    const url = parseOrderUrl(file.url);
    const result = url ? await fetchRemoteFile(url, MAX_UPLOAD_BYTES) : { error: "Not a valid URL" };
    const name = "error" in result ? null : remoteFilename(file.name, result.contentType, result.url);
    if ("error" in result || !name) {
      logger.info({ url: file.url, error: "error" in result ? result.error : "not a PDF or image" }, "Shop file download failed");
      failed.push(file.name);
      continue;
    }
    downloads.push({ name, bytes: result.bytes });
  }
  if (downloads.length) {
    const stored = await storePartFiles(part.id, downloads);
    if ("error" in stored) return stored;
    revalidate(part.id);
  }
  return {
    attached: downloads.length,
    ...(failed.length ? { error: `Could not download ${failed.join(", ")}` } : {}),
  };
}

/**
 * Copies the files ticked on a duplicate's form from the original onto the
 * new part (copyStoredFiles). Files that fail are reported; the others are
 * still copied.
 */
export async function copyPartFiles(input: {
  partId: string;
  fileIds: string[];
}): Promise<Result & { copied?: number }> {
  if (!(await getSession())) return { error: "You must be signed in" };
  if (!isUuid(String(input.partId))) return { error: "Part not found" };
  const part = await db.query.parts.findFirst({ where: eq(parts.id, input.partId), columns: { id: true } });
  if (!part) return { error: "Part not found" };
  const ids = (Array.isArray(input.fileIds) ? input.fileIds : []).map(String).filter(isUuid).slice(0, 50);
  const result = await copyStoredFiles(part.id, ids);
  if ("error" in result) return result;
  if (result.copied) revalidate(part.id);
  return {
    copied: result.copied,
    ...(result.failed.length ? { error: `Could not copy ${result.failed.join(", ")}` } : {}),
  };
}

export async function deletePart(input: { id: string }): Promise<Result> {
  if (!(await getSession())) return { error: "You must be signed in" };
  return mutations.deletePart(input.id);
}

export async function deletePartFile(input: { fileId: string }): Promise<Result> {
  if (!(await getSession())) return { error: "You must be signed in" };
  const [file] = await db
    .delete(files)
    .where(eq(files.id, input.fileId))
    .returning({ partId: files.partId, key: files.storageKey });
  if (!file) return { error: "File not found" };
  try {
    await blobStore().delete([file.key]);
  } catch (err) {
    logger.warn({ err }, `Failed to delete stored file ${input.fileId}`);
  }
  revalidate(file.partId);
  return {};
}

// Makes an image the part's thumbnail by moving it to the front.
export async function makeCoverImage(input: { fileId: string }): Promise<Result> {
  if (!(await getSession())) return { error: "You must be signed in" };
  const file = await db.query.files.findFirst({
    where: eq(files.id, input.fileId),
    columns: { partId: true },
  });
  if (!file) return { error: "File not found" };
  await db.transaction(async (tx) => {
    const all = await tx
      .select({ id: files.id })
      .from(files)
      .where(eq(files.partId, file.partId))
      .orderBy(files.position, files.createdAt);
    const ordered = [input.fileId, ...all.map((f) => f.id).filter((id) => id !== input.fileId)];
    for (const [position, id] of ordered.entries()) {
      await tx.update(files).set({ position }).where(eq(files.id, id));
    }
  });
  revalidate(file.partId);
  return {};
}

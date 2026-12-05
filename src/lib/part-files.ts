// Stores files on a part: blob first, then the row, appended after the
// part's existing files (the first image is the thumbnail). Shared by the
// upload route, attaching a shop's datasheet/photo and copying another
// part's files. Callers validate names (fileKind) and sizes first.

import { asc, count, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { files } from "@/db/schema";
import { blobStore, newStorageKey } from "@/lib/storage";
import { contentTypeFor, fileKind } from "@/lib/file-kind";
import { logger } from "@/lib/logger";

export async function storePartFiles(
  partId: string,
  uploads: { name: string; bytes: Uint8Array }[],
): Promise<{ ids: string[] } | { error: string }> {
  const [{ value: existing }] = await db
    .select({ value: count() })
    .from(files)
    .where(eq(files.partId, partId));

  const ids: string[] = [];
  for (const [index, upload] of uploads.entries()) {
    const key = newStorageKey(upload.name);
    try {
      await blobStore().put(key, upload.bytes, contentTypeFor(upload.name));
    } catch (err) {
      logger.error({ err }, `Failed to store upload ${upload.name}`);
      return { error: "Storage is unavailable" };
    }
    const [row] = await db
      .insert(files)
      .values({
        partId,
        storageKey: key,
        filename: upload.name,
        kind: fileKind(upload.name)!,
        size: upload.bytes.byteLength,
        position: existing + index,
      })
      .returning({ id: files.id });
    ids.push(row.id);
  }
  return { ids };
}

/**
 * Copies files of other parts onto `partId` (a duplicate's ticked datasheet),
 * in their original order. Each copy gets its own blob under a new key —
 * never a shared one, since deleting a file deletes its blob. Read and
 * stored one at a time to bound memory; the ones that fail are named in
 * `failed` and the others are still copied.
 */
export async function copyStoredFiles(
  partId: string,
  fileIds: string[],
): Promise<{ copied: number; failed: string[] } | { error: string }> {
  if (fileIds.length === 0) return { copied: 0, failed: [] };
  const sources = await db
    .select({ storageKey: files.storageKey, filename: files.filename })
    .from(files)
    .where(inArray(files.id, fileIds))
    .orderBy(asc(files.position), asc(files.createdAt));

  let copied = 0;
  const failed: string[] = [];
  for (const source of sources) {
    let bytes: Uint8Array;
    try {
      const body = await blobStore().get(source.storageKey);
      if (!body) throw new Error("blob missing");
      bytes = new Uint8Array(await new Response(body.stream).arrayBuffer());
    } catch (err) {
      logger.warn({ err, key: source.storageKey }, `Failed to read ${source.filename} for copying`);
      failed.push(source.filename);
      continue;
    }
    const stored = await storePartFiles(partId, [{ name: source.filename, bytes }]);
    if ("error" in stored) return stored;
    copied++;
  }
  return { copied, failed };
}

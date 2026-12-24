import { shownKey } from "../../netlify/functions/lib/keys";
import type { KV } from "../../netlify/functions/lib/kv";
import { kindOfKey } from "../../netlify/functions/lib/repo";

export interface MirrorReport {
  copied: number;
  skipped: number;
  deleted: number;
  /** How many source keys each prefix holds (all HQs' data together, under `hq-data/`). */
  byPrefix: Record<string, number>;
  mismatches: string[];
}

type Kind = "text" | "bytes";

/** All a copy needs of the store it reads, so it can't write to it. */
export type MirrorSource = Pick<KV, "list" | "getText" | "getBytes">;

/** The keys, for a message. Invites and logins are named by their prefix alone, once. */
const named = (keys: string[]) => [...new Set(keys.map(shownKey))].join(", ");

async function sha256(b: ArrayBuffer): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", b));
  return [...d].map((x) => x.toString(16).padStart(2, "0")).join("");
}

/**
 * Makes `target` hold exactly what `source` holds, then checks it does. Text is always copied;
 * bytes (mp3 parts and covers never change once written) only when the target lacks the key.
 * Stops before writing anything if the source holds a key of a kind it doesn't know, if the source is empty while the
 * target isn't (a mistyped namespace lists as empty), or if keys would be deleted while `allowDelete` is false.
 * With `onlyAdd`, text the target already has is left as it is too: where it differs, the check reports it.
 * What is added to the source while this runs isn't copied, and is reported as a mismatch. `advice` is what to do about
 * a mismatch, in the words of the command that copies.
 */
export async function mirrorStore(
  source: MirrorSource,
  target: KV,
  opts: {
    dryRun: boolean;
    allowDelete?: boolean;
    onlyAdd?: boolean;
    advice?: { added?: string; bytesDiffer?: string };
    log?: (line: string) => void;
  },
): Promise<MirrorReport> {
  const log = opts.log ?? (() => {});
  // Sorted here: Blobs promises no order, and the verify step compares the two lists.
  const sourceKeys = (await source.list("")).sort();
  const kinds = new Map<string, Kind>();
  const byPrefix: Record<string, number> = {};
  const unknown: string[] = [];
  for (const k of sourceKeys) {
    const kind = kindOfKey(k);
    if (kind === undefined) {
      unknown.push(k);
      continue;
    }
    kinds.set(k, kind);
    const p = k.slice(0, k.indexOf("/") + 1);
    byPrefix[p] = (byPrefix[p] ?? 0) + 1;
  }
  if (unknown.length) throw new Error(`unknown key prefixes, nothing copied: ${named(unknown)}`);

  const targetKeys = new Set(await target.list(""));
  if (sourceKeys.length === 0 && targetKeys.size > 0) {
    throw new Error(`the source is empty and the target holds ${targetKeys.size} keys, nothing changed: check --from and --namespace`);
  }
  const inSource = new Set(sourceKeys);
  const extra = [...targetKeys].filter((k) => !inSource.has(k));
  if (extra.length > 0 && opts.allowDelete === false && !opts.dryRun) {
    throw new Error(`${extra.length} keys are only in the target and would be deleted, nothing changed: ${named(extra)}`);
  }
  const report: MirrorReport = { copied: 0, skipped: 0, deleted: 0, byPrefix, mismatches: [] };

  for (const k of sourceKeys) {
    if (targetKeys.has(k) && (opts.onlyAdd || kinds.get(k) === "bytes")) {
      report.skipped++;
      continue;
    }
    if (!opts.dryRun) {
      if (kinds.get(k) === "text") {
        const v = await source.getText(k);
        if (v === null) throw new Error(`${shownKey(k)} could not be read as text`);
        await target.setText(k, v);
      } else {
        const v = await source.getBytes(k);
        if (v === null) throw new Error(`${shownKey(k)} could not be read as bytes`);
        await target.setBytes(k, v);
      }
    }
    report.copied++;
    if (report.copied % 50 === 0) log(`copied ${report.copied}…`);
  }

  for (const k of extra) {
    if (!opts.dryRun) await target.delete(k);
    report.deleted++;
  }
  log(`${opts.dryRun ? "would copy" : "copied"} ${report.copied}, skipped ${report.skipped}, ${opts.dryRun ? "would delete" : "deleted"} ${report.deleted}`);
  if (opts.dryRun) return report;

  const after = (await target.list("")).sort();
  if (after.join("\n") !== sourceKeys.join("\n")) {
    const missing = sourceKeys.filter((k) => !after.includes(k));
    const left = after.filter((k) => !inSource.has(k));
    report.mismatches.push(`key lists differ: missing [${named(missing)}], extra [${named(left)}]`);
  }
  for (const k of sourceKeys) {
    if (kinds.get(k) === "text") {
      if ((await source.getText(k)) !== (await target.getText(k))) report.mismatches.push(`${shownKey(k)}: text differs`);
    } else {
      const [a, b] = await Promise.all([source.getBytes(k), target.getBytes(k)]);
      if (!a || !b || a.byteLength !== b.byteLength || (await sha256(a)) !== (await sha256(b))) {
        report.mismatches.push(`${shownKey(k)}: bytes differ${opts.advice?.bytesDiffer ? `. ${opts.advice.bytesDiffer}` : ""}`);
      }
    }
  }
  // Listed again last, to also see what was added during the check.
  const added = (await source.list("")).filter((k) => !inSource.has(k));
  if (added.length > 0) {
    report.mismatches.push(`added to the source while this ran, so not copied: ${named(added)}. ${opts.advice?.added ?? "Run the copy again"}`);
  }
  log(`verified ${sourceKeys.length} keys, ${report.mismatches.length} mismatches`);
  return report;
}

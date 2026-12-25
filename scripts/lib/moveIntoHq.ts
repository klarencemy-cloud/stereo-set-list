import type { HqRecord } from "../../netlify/functions/lib/hqs";
import type { KV } from "../../netlify/functions/lib/kv";
import { HQS } from "../../netlify/functions/lib/keys";
import { readJson } from "../../netlify/functions/lib/records";
import { UUID } from "../../netlify/functions/lib/checks";
import { BAND_PREFIXES, kindOfKey } from "../../netlify/functions/lib/repo";
import { hqDataPrefix, scopedKV } from "../../netlify/functions/lib/scopedKV";
import { mirrorStore, type MirrorReport, type MirrorSource } from "./mirror";

const START_AGAIN = "The originals are untouched: create a new HQ and move into that";

const WHAT: Record<string, string> = { "songs/": "a song", "gigs/": "a gig", "tracks/": "a recording", "covers/": "a cover photo", "audio/": "part of a recording", "events/": "an event", "categories/": "the categories" };

/**
 * Copies the data of the band that used the site before it had HQs (at the top of the store) into the HQ `hqId`, ids and
 * all, and checks the copy. The originals stay. Reads only the band's own data and that HQ, and writes only to that HQ.
 *
 * It can be run again after being cut short: an item the HQ doesn't have yet is copied, one it has unchanged is left. One
 * that differs was edited since, in the HQ or in the original, as no item is ever half written. That, or anything in the
 * HQ that isn't in the original data, is refused, before the first write.
 */
export async function moveIntoHq(kv: KV, hqId: string, opts: { dryRun: boolean; log?: (line: string) => void }): Promise<MirrorReport> {
  if (!UUID.test(hqId)) throw new Error(`"${hqId}" isn't an HQ's id`);
  const hq = await readJson<HqRecord>(kv, `${HQS}${hqId}`);
  if (!hq) throw new Error(`there is no HQ ${hqId} in this namespace`);
  if (hq.deletedAt) throw new Error(`the HQ ${hqId} is deleted`);

  const original: MirrorSource = {
    // Asks the store each time, so that the check at the end sees what was added meanwhile.
    list: async (prefix) => (await Promise.all(BAND_PREFIXES.map((p) => kv.list(p)))).flat().filter((k) => k.startsWith(prefix)),
    getText: (k) => kv.getText(k),
    getBytes: (k) => kv.getBytes(k),
  };
  const keys = await original.list("");
  if (keys.length === 0) throw new Error("there is nothing to move: check --namespace");

  const inHq = scopedKV(kv, hqDataPrefix(hqId));
  const there = await inHq.list("");
  const known = new Set(keys);
  const others = there.filter((k) => !known.has(k));
  if (others.length > 0) {
    const named = others.map((k) => {
      const what = hq.cover && k === `covers/${hq.cover}` ? "the band cover photo" : WHAT[k.slice(0, k.indexOf("/") + 1)];
      return what ? `${k} (${what})` : k;
    });
    throw new Error(`the HQ holds what the original data doesn't, nothing changed: ${named.join(", ")}. Create a new HQ and move into it before anything is added`);
  }

  const edited: string[] = [];
  for (const k of there) {
    if (kindOfKey(k) === "text" && (await kv.getText(k)) !== (await inHq.getText(k))) edited.push(k);
  }
  if (edited.length > 0) {
    throw new Error(`edited since an earlier run, in the HQ or in the original, nothing changed: ${edited.join(", ")}. ${START_AGAIN}`);
  }

  // onlyAdd: should someone edit an item in the HQ while this runs, their edit stays, and the check reports it.
  return mirrorStore(original, inHq, {
    dryRun: opts.dryRun,
    allowDelete: false,
    onlyAdd: true,
    // A photo or recording the HQ has is never written again, so running the move again wouldn't put it right.
    advice: { added: "Run the move again", bytesDiffer: START_AGAIN },
    log: opts.log,
  });
}

import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { shownKey } from "../../netlify/functions/lib/keys";
import { readEach, type KV } from "../../netlify/functions/lib/kv";

type Kind = ".txt" | ".bin";

/** In a backup's folder until it is finished and checked. No key can have this file name: every key's file has an ending. */
export const UNFINISHED = "UNFINISHED-BACKUP";

/** What a file name may hold as it is. Capitals aren't among them: Windows takes A and a for one file. */
const PLAIN = /^[a-z0-9_-]$/;
/** Names Windows keeps for devices, whatever their ending. */
const RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/;
/** Windows and Linux both stop at 255 characters a name. */
const LONGEST = 200;
/** After a folder name that is only the first part of a name too long for one. */
const GOES_ON = "~";

const escapeChar = (c: string) => [...Buffer.from(c, "utf8")].map((b) => `%${b.toString(16).padStart(2, "0")}`).join("");
const escapeReserved = (name: string) => (RESERVED.test(name) ? escapeChar(name[0]) + name.slice(1) : name);

/** The names one part of a key (between two "/") is stored under: one, or for a long part folders inside each other. */
function namesOf(part: string): string[] {
  if (part === "") return ["%"];
  const name = [...part].map((c) => (PLAIN.test(c) ? c : escapeChar(c))).join("");
  const names: string[] = [];
  for (let at = 0; at < name.length; at += LONGEST) {
    const rest = at + LONGEST < name.length;
    names.push(escapeReserved(name.slice(at, at + LONGEST)) + (rest ? GOES_ON : ""));
  }
  return names;
}
const pathOf = (key: string) => key.split("/").flatMap(namesOf).join("/");

/** The key stored at `path` (with "/", without its ending), or null when it isn't the file name of any key. */
function keyOf(path: string): string | null {
  try {
    const key = path.replaceAll(`${GOES_ON}/`, "").split("/").map((name) => (name === "%" ? "" : decodeURIComponent(name))).join("/");
    return pathOf(key) === path ? key : null;
  } catch {
    return null;
  }
}

function orNull<T>(read: () => T): T | null {
  try {
    return read();
  } catch (e) {
    const { code } = e as NodeJS.ErrnoException;
    if (code === "ENOENT" || code === "ENOTDIR") return null;
    throw e;
  }
}

/**
 * A store in a folder: one file for each key, `.txt` for text and `.bin` for bytes, in folders named after the key's
 * parts. Every key gets its own file, inside `dir`, also on Windows: what a file name can't hold is written as %xx.
 * For backups and trials, one program at a time.
 */
export function folderKV(dir: string): KV {
  const root = resolve(dir);
  if (existsSync(join(root, UNFINISHED))) throw new Error(`the backup in ${root} never finished, so it can't be used`);

  const fileOf = (k: string, kind: Kind) => join(root, ...pathOf(k).split("/")) + kind;

  // A file's own times can repeat within a tick of the clock, so this program's writes are counted too.
  const opened = randomUUID();
  const writes = new Map<string, number>();
  const etagOf = (k: string) => {
    const s = statSync(fileOf(k, ".txt"), { bigint: true });
    return `"${opened}-${writes.get(k) ?? 0}-${s.ino}-${s.mtimeNs}-${s.size}"`;
  };

  function remove(k: string, kind: Kind) {
    writes.set(k, (writes.get(k) ?? 0) + 1);
    rmSync(fileOf(k, kind), { force: true });
  }
  function put(k: string, kind: Kind, v: string | Uint8Array) {
    const file = fileOf(k, kind);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, v);
    remove(k, kind === ".txt" ? ".bin" : ".txt");
  }
  const readText = (k: string) => orNull(() => readFileSync(fileOf(k, ".txt"), "utf8"));

  return {
    async getText(k) {
      return readText(k);
    },
    async setText(k, v) {
      put(k, ".txt", v);
    },
    async getTextTagged(k) {
      return orNull(() => ({ value: readFileSync(fileOf(k, ".txt"), "utf8"), etag: etagOf(k) }));
    },
    async setTextIfMatch(k, v, etag) {
      if (orNull(() => etagOf(k)) !== etag) return false;
      put(k, ".txt", v);
      return true;
    },
    async setTextIfNew(k, v) {
      if (orNull(() => etagOf(k)) !== null) return false;
      put(k, ".txt", v);
      return true;
    },
    async getBytes(k) {
      const read = orNull(() => readFileSync(fileOf(k, ".bin")));
      return read && new Uint8Array(read).buffer;
    },
    async setBytes(k, v) {
      put(k, ".bin", new Uint8Array(v));
    },
    async delete(k) {
      remove(k, ".txt");
      remove(k, ".bin");
    },
    async list(prefix) {
      const found = orNull(() => readdirSync(root, { recursive: true, withFileTypes: true })) ?? [];
      const keys: string[] = [];
      for (const f of found) {
        if (!f.isFile() || !/\.(txt|bin)$/.test(f.name)) continue;
        const path = relative(root, join(f.parentPath, f.name)).split(sep).join("/");
        const key = keyOf(path.slice(0, -".txt".length));
        if (key === null) throw new Error(`${shownKey(path)} isn't a file this store made: was it renamed or added by hand?`);
        if (key.startsWith(prefix)) keys.push(key);
      }
      return keys.sort();
    },
    getAllText(prefix) {
      return readEach(this, prefix);
    },
  };
}

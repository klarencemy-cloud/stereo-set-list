import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { memoryKV } from "../../netlify/functions/lib/kv";
import { backupStore } from "../../scripts/lib/backup";
import { folderKV } from "../../scripts/lib/folderKV";
import { mirrorStore } from "../../scripts/lib/mirror";
import { kvContract } from "./kvContract";

const base = mkdtempSync(join(tmpdir(), "folder-kv-"));
afterAll(() => rmSync(base, { recursive: true, force: true }));
let folders = 0;
const newFolder = () => join(base, `store ${++folders}`);
const bytes = (...b: number[]) => new Uint8Array(b).buffer as ArrayBuffer;
const filesIn = (dir: string) => (readdirSync(dir, { recursive: true, withFileTypes: true })).filter((f) => f.isFile()).map((f) => join(f.parentPath, f.name));

kvContract("folderKV", () => folderKV(newFolder()));

describe("folderKV", () => {
  it("keeps one file for each key, with nothing but the value in it", async () => {
    const dir = newFolder();
    const kv = folderKV(dir);
    await kv.setText("songs/a-1", '{"title":"Señorita"}');
    await kv.setBytes("audio/t/0", bytes(1, 2));
    expect(filesIn(dir).sort()).toEqual([join(dir, "audio", "t", "0.bin"), join(dir, "songs", "a-1.txt")]);
    expect(readFileSync(join(dir, "songs", "a-1.txt"), "utf8")).toBe('{"title":"Señorita"}');
  });

  // Windows can't store some of these as they are, and takes others for the same file.
  const AWKWARD = [
    "songs/A", "songs/a", "songs/é", "songs/É", "songs/a:b", "songs/a?b*c|d<e>f\"g", "songs/a\\b", "songs/a.", "songs/a", "songs/a ",
    "songs/a.txt", "songs/a.bin", "songs/a%2e", "songs/con", "songs/nul", "songs/com1", "aux/1", "songs/a/b", "songs", "songs/", "songs//a",
    "songs/~", "songs/a~", `songs/${"x".repeat(200)}`, `songs/${"x".repeat(201)}`, `songs/${"X".repeat(400)}`, `songs/${"歌".repeat(90)}`, "UNFINISHED-BACKUP",
  ];

  it("tells every key apart, whatever is in it", async () => {
    const dir = newFolder();
    const kv = folderKV(dir);
    const keys = [...new Set(AWKWARD)];
    for (const k of keys) await kv.setText(k, `text of ${k}`);
    expect(await folderKV(dir).list("")).toEqual([...keys].sort());
    for (const k of keys) expect(await kv.getText(k)).toBe(`text of ${k}`);
  });

  it("never leaves its folder, whatever the key", async () => {
    const dir = newFolder();
    const before = readdirSync(base).length;
    const kv = folderKV(dir);
    const keys = ["../out", "../../out", "songs/../../out", "..", ".", "/out", "C:/out", "C:\\out", "\\\\server\\out", "..\\out", "songs/..\\..\\out"];
    for (const k of keys) await kv.setText(k, k);
    expect(await kv.list("")).toEqual([...keys].sort());
    expect(readdirSync(base).length).toBe(before + 1);
    expect(filesIn(dir)).toHaveLength(keys.length);
  });

  it("a folder that isn't there is an empty store, and reading doesn't make it", async () => {
    const dir = newFolder();
    expect(await folderKV(dir).list("")).toEqual([]);
    expect(existsSync(dir)).toBe(false);
  });

  it("says so when a file was renamed, which would be read under the wrong key or not at all", async () => {
    const dir = newFolder();
    await folderKV(dir).setText("songs/a", "x");
    writeFileSync(join(dir, "songs", "A copy.txt"), "x");
    await expect(folderKV(dir).list("")).rejects.toThrow(/A copy\.txt/);
  });

  it("one that saw a value before another changed it doesn't write over that", async () => {
    const dir = newFolder();
    const [one, other] = [folderKV(dir), folderKV(dir)];
    await one.setText("songs/a", "first");
    const seen = (await one.getTextTagged("songs/a"))!;
    await other.setText("songs/a", "a longer second");
    expect(await one.setTextIfMatch("songs/a", "third", seen.etag)).toBe(false);
    expect(await one.getText("songs/a")).toBe("a longer second");
  });
});

/** A store with every kind of thing the site keeps. */
async function everything() {
  const kv = memoryKV();
  for (const k of ["songs/1", "gigs/1", "tracks/1", "people/1", "sessions/1/f0", "hqs/1", "invites/K7QM42XP", "hq-data/1/songs/9"]) {
    await kv.setText(k, `text of ${k}`);
  }
  await kv.setBytes("audio/1/0", bytes(1, 2, 3));
  await kv.setBytes("hq-data/1/covers/c", bytes(9));
  return kv;
}

it("folderKV never names an invite code when a file in it was renamed", async () => {
  const dir = newFolder();
  mkdirSync(join(dir, "invites"), { recursive: true });
  writeFileSync(join(dir, "invites", "abcd2345 (1).txt"), "x");
  await expect(folderKV(dir).list("")).rejects.toThrow(/^invites\/ isn't a file this store made/);
});

describe("backupStore", () => {
  it("copies everything there is, people, logins and HQs too, and gives a store to copy back from", async () => {
    const kv = await everything();
    const dir = join(newFolder(), "deeper", "backup");
    const report = await backupStore(kv, dir);
    expect(report).toMatchObject({ copied: 10, mismatches: [] });

    const back = memoryKV();
    expect((await mirrorStore(folderKV(dir), back, { dryRun: false })).mismatches).toEqual([]);
    expect(await back.list("")).toEqual(await kv.list(""));
    expect(await back.getText("people/1")).toBe("text of people/1");
    expect([...new Uint8Array((await back.getBytes("audio/1/0"))!)]).toEqual([1, 2, 3]);
  });

  it("never writes to the store", async () => {
    const kv = await everything();
    const refuse = () => Promise.reject(new Error("written to"));
    const readOnly = { ...kv, setText: refuse, setTextIfMatch: refuse, setBytes: refuse, delete: refuse };
    expect((await backupStore(readOnly, newFolder())).copied).toBe(10);
  });

  it("backup refuses a folder that isn't empty", async () => {
    const kv = await everything();
    const dir = newFolder();
    mkdirSync(dir);
    writeFileSync(join(dir, "mine.txt"), "mine");
    await expect(backupStore(kv, dir)).rejects.toThrow(/isn't empty/);
    expect(readdirSync(dir)).toEqual(["mine.txt"]);
  });

  it("refuses a second backup into the same folder, and a file in place of one", async () => {
    const kv = await everything();
    const dir = newFolder();
    await backupStore(kv, dir);
    await expect(backupStore(kv, dir)).rejects.toThrow(/isn't empty/);
    const file = newFolder();
    writeFileSync(file, "mine");
    await expect(backupStore(kv, file)).rejects.toThrow(/isn't a folder/);
    expect(readFileSync(file, "utf8")).toBe("mine");
  });

  it("takes an empty folder that is already there", async () => {
    const dir = newFolder();
    mkdirSync(dir);
    expect((await backupStore(await everything(), dir)).copied).toBe(10);
  });

  it("refuses a folder inside this repo or any other, where private data could be committed", async () => {
    const kv = await everything();
    const inside = resolve("made-up-backup", "deeper");
    await expect(backupStore(kv, inside)).rejects.toThrow(/Git/);
    expect(existsSync(resolve("made-up-backup"))).toBe(false);
    await expect(backupStore(kv, resolve("."))).rejects.toThrow(/Git/);

    const other = newFolder();
    mkdirSync(join(other, ".git"), { recursive: true });
    await expect(backupStore(kv, join(other, "backup"))).rejects.toThrow(/Git/);
  });

  it("refuses a store with nothing in it (a mistyped namespace), leaving no folder behind", async () => {
    const dir = newFolder();
    await expect(backupStore(memoryKV(), dir)).rejects.toThrow(/nothing/);
    expect(existsSync(dir)).toBe(false);
  });

  it("a backup cut short doesn't pass for a finished one", async () => {
    const kv = await everything();
    const dir = newFolder();
    let reads = 0;
    const failing = { ...kv, getText: async (k: string) => (++reads > 3 ? Promise.reject(new Error("no signal")) : kv.getText(k)) };
    await expect(backupStore(failing, dir)).rejects.toThrow("no signal");
    expect(filesIn(dir).length).toBeGreaterThan(1);
    expect(() => folderKV(dir)).toThrow(/never finished/);
    await expect(backupStore(kv, dir)).rejects.toThrow(/isn't empty/);
  });

  it("neither does one that misses something added while it was made", async () => {
    const kv = await everything();
    const dir = newFolder();
    const busy = { ...kv, getText: async (k: string) => (await kv.setText("songs/new", "x"), kv.getText(k)) };
    expect((await backupStore(busy, dir)).mismatches).toEqual(["added to the source while this ran, so not copied: songs/new. Make a new backup"]);
    expect(() => folderKV(dir)).toThrow(/never finished/);
  });

  it("neither does one whose check found a difference", async () => {
    const kv = await everything();
    const dir = newFolder();
    let reads = 0;
    // Someone saves the song while it is being copied.
    const changing = { ...kv, getText: async (k: string) => (k === "songs/1" ? `version ${++reads}` : kv.getText(k)) };
    expect((await backupStore(changing, dir)).mismatches).toEqual([expect.stringContaining("songs/1")]);
    expect(() => folderKV(dir)).toThrow(/never finished/);
  });
});

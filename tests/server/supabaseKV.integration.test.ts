import { afterAll, describe, expect, it } from "vitest";
import type { KV } from "../../netlify/functions/lib/kv";
import { supabaseKV } from "../../netlify/functions/lib/supabaseKV";
import { kvContract } from "./kvContract";

// Runs against a real Supabase project, in throwaway `test-…` namespaces. Off unless RUN_SUPABASE_TESTS=1.
describe.skipIf(process.env.RUN_SUPABASE_TESTS !== "1")("supabaseKV against Supabase", () => {
  const made: KV[] = [];
  let n = 0;
  const make = () => {
    const kv = supabaseKV({
      url: process.env.SUPABASE_URL ?? "",
      secretKey: process.env.SUPABASE_SECRET_KEY ?? "",
      namespace: `test-${Date.now()}-${n++}`,
      pageSize: 2,
    });
    made.push(kv);
    return kv;
  };

  afterAll(async () => {
    for (const kv of made) for (const k of await kv.list("")) await kv.delete(k);
  }, 30_000);

  kvContract("supabaseKV", make);

  it("keeps namespaces apart", async () => {
    const a = make();
    const b = make();
    await a.setText("songs/same", "in a");
    await b.setText("songs/same", "in b");
    expect(await a.getText("songs/same")).toBe("in a");
    expect(await b.getText("songs/same")).toBe("in b");
    await a.delete("songs/same");
    expect(await a.getText("songs/same")).toBeNull();
    expect(await b.getText("songs/same")).toBe("in b");
  }, 30_000);
});

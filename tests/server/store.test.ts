import { describe, expect, it, vi } from "vitest";

vi.mock("@netlify/blobs", () => ({ getStore: vi.fn(() => ({})) }));

import { getStore } from "@netlify/blobs";
import { storeKV } from "../../netlify/functions/lib/store";

const supa = {
  STORAGE_BACKEND: "supabase",
  SUPABASE_URL: "https://x.supabase.co",
  SUPABASE_SECRET_KEY: "k",
  STORAGE_NAMESPACE: "dev",
};

describe("storeKV", () => {
  it("uses Blobs when STORAGE_BACKEND is unset, empty or blobs", () => {
    for (const env of [{}, { STORAGE_BACKEND: "" }, { STORAGE_BACKEND: "blobs" }]) {
      vi.mocked(getStore).mockClear();
      storeKV(env);
      expect(getStore).toHaveBeenLastCalledWith({ name: "band", consistency: "strong" });
    }
  });

  it("uses Supabase when asked and fully set up", () => {
    vi.mocked(getStore).mockClear();
    expect(storeKV(supa)).toBeDefined();
    expect(getStore).not.toHaveBeenCalled();
  });

  it("throws on an unknown backend instead of guessing", () => {
    expect(() => storeKV({ STORAGE_BACKEND: "supabse" })).toThrow(/STORAGE_BACKEND/);
  });

  it.each(["SUPABASE_URL", "SUPABASE_SECRET_KEY", "STORAGE_NAMESPACE"])("throws naming %s when it is missing", (name) => {
    expect(() => storeKV({ ...supa, [name]: undefined })).toThrow(name);
  });

  it("throws on a malformed namespace", () => {
    expect(() => storeKV({ ...supa, STORAGE_NAMESPACE: "Prod" })).toThrow(/STORAGE_NAMESPACE/);
  });

  it("never puts the secret key in an error", () => {
    const secret = "sb_secret_do_not_print";
    for (const env of [
      { ...supa, SUPABASE_SECRET_KEY: secret, SUPABASE_URL: undefined },
      { ...supa, SUPABASE_SECRET_KEY: secret, STORAGE_NAMESPACE: "Bad" },
    ]) {
      expect(() => storeKV(env)).toThrow();
      try {
        storeKV(env);
      } catch (e) {
        expect(String(e)).not.toContain(secret);
      }
    }
  });
});

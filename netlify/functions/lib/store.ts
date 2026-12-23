import { blobsKV, type KV } from "./kv.js";
import { isValidNamespace, supabaseKV } from "./supabaseKV.js";

/**
 * The store the functions use, chosen by STORAGE_BACKEND: Netlify Blobs (unset, empty or "blobs")
 * or Supabase ("supabase"). A typo or a missing setting throws rather than falling back, so the
 * site can never quietly write to the wrong data. Errors name settings, never their values.
 */
export function storeKV(env: Record<string, string | undefined> = process.env): KV {
  const backend = env.STORAGE_BACKEND ?? "";
  if (backend === "" || backend === "blobs") return blobsKV();
  if (backend !== "supabase") {
    throw new Error(`STORAGE_BACKEND must be "blobs" or "supabase", got "${backend}"`);
  }
  const need = (name: string) => {
    const v = env[name];
    if (!v) throw new Error(`${name} is not set`);
    return v;
  };
  const url = need("SUPABASE_URL");
  const secretKey = need("SUPABASE_SECRET_KEY");
  const namespace = need("STORAGE_NAMESPACE");
  if (!isValidNamespace(namespace)) {
    throw new Error(`STORAGE_NAMESPACE must be lowercase letters, digits and -, at most 40, got "${namespace}"`);
  }
  return supabaseKV({ url, secretKey, namespace });
}

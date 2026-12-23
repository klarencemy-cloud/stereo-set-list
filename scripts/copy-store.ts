// Copies everything the site stores from one backend to the other, then checks the copy.
// Usage: node --env-file=.env --import tsx scripts/copy-store.ts --from blobs --to supabase --namespace dev [--dry-run] [--allow-delete]
// Prints counts and key names only, never a setting's value.
import { blobsKV, type KV } from "../netlify/functions/lib/kv";
import { supabaseKV } from "../netlify/functions/lib/supabaseKV";
import { mirrorStore } from "./lib/mirror";

const USAGE =
  "usage: copy-store --from blobs|supabase --to blobs|supabase --namespace <ns> [--dry-run] [--allow-delete]\n" +
  "  --from and --to must differ; --namespace (prod, dev, …) is the Supabase side and has no default.\n" +
  "  --allow-delete also deletes what only the target has; without it, such a copy stops before changing anything.";

type Backend = "blobs" | "supabase";

function parseArgs(argv: string[]) {
  const out: { from?: string; to?: string; namespace?: string; dryRun: boolean; allowDelete: boolean } = {
    dryRun: false,
    allowDelete: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--dry-run") out.dryRun = true;
    else if (a === "--allow-delete") out.allowDelete = true;
    else if (a === "--from" || a === "--to" || a === "--namespace") {
      const v = argv[++i];
      if (v === undefined || v.startsWith("--")) throw new Error(`${a} needs a value`);
      out[a.slice(2) as "from" | "to" | "namespace"] = v;
    } else throw new Error(`unknown argument ${a}`);
  }
  const isBackend = (v?: string): v is Backend => v === "blobs" || v === "supabase";
  if (!isBackend(out.from) || !isBackend(out.to)) throw new Error("--from and --to must be blobs or supabase");
  if (out.from === out.to) throw new Error("--from and --to must differ");
  if (!out.namespace) throw new Error("--namespace is required");
  return { from: out.from, to: out.to, namespace: out.namespace, dryRun: out.dryRun, allowDelete: out.allowDelete };
}

function need(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set`);
  return v;
}

function open(backend: Backend, namespace: string): KV {
  if (backend === "blobs") return blobsKV({ siteID: need("NETLIFY_SITE_ID"), token: need("NETLIFY_AUTH_TOKEN") });
  return supabaseKV({ url: need("SUPABASE_URL"), secretKey: need("SUPABASE_SECRET_KEY"), namespace });
}

async function main(): Promise<number> {
  let args: ReturnType<typeof parseArgs>;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.error(`${(e as Error).message}\n${USAGE}`);
    return 1;
  }
  const label = `${args.from} → ${args.to} (namespace ${args.namespace})${args.dryRun ? ", dry run" : ""}`;
  console.log(label);
  const report = await mirrorStore(open(args.from, args.namespace), open(args.to, args.namespace), {
    dryRun: args.dryRun,
    allowDelete: args.allowDelete,
    log: (line) => console.log(line),
  });
  console.log(JSON.stringify(report, null, 2));
  return report.mismatches.length ? 1 : 0;
}

// Sets the exit code and lets Node finish on its own. Calling process.exit() while fetch's
// connections are still closing crashes Node on Windows (a libuv assertion, exit code 127),
// which hides whether the copy worked.
main().then(
  (code) => {
    process.exitCode = code;
  },
  (e) => {
    console.error(`copy failed: ${(e as Error).message}`);
    process.exitCode = 1;
  },
);

// Copies everything the site stores from one backend to the other, then checks the copy.
// Usage: node --env-file=.env --import tsx scripts/copy-store.ts --from blobs --to supabase --namespace dev [--dry-run] [--allow-delete]
// Prints counts and key names only, never a setting's value.
import { openStore, readFlags, required, runCommand, type Backend } from "./lib/commandLine";
import { mirrorStore } from "./lib/mirror";

const USAGE =
  "usage: copy-store --from blobs|supabase --to blobs|supabase --namespace <ns> [--dry-run] [--allow-delete]\n" +
  "  --from and --to must differ; --namespace (prod, dev, …) is the Supabase side and has no default.\n" +
  "  --allow-delete also deletes what only the target has; without it, such a copy stops before changing anything.";

const isBackend = (v?: string): v is Backend => v === "blobs" || v === "supabase";

runCommand("copy", USAGE, (argv) => {
  const flags = readFlags(argv, ["from", "to", "namespace"], ["dry-run", "allow-delete"]);
  const { from, to } = flags;
  if (!isBackend(from) || !isBackend(to)) throw new Error("--from and --to must be blobs or supabase");
  if (from === to) throw new Error("--from and --to must differ");
  const namespace = required("namespace", flags.namespace);
  const dryRun = flags["dry-run"];
  return {
    label: `${from} → ${to} (namespace ${namespace})${dryRun ? ", dry run" : ""}`,
    run: (log) => mirrorStore(openStore(from, namespace), openStore(to, namespace), { dryRun, allowDelete: flags["allow-delete"], log }),
  };
});

// Copies the band's data from before there were HQs into an HQ of the same namespace of Supabase, then checks the copy.
// The originals stay as they are. Make a backup first (backup-store), then a --dry-run, then the real run.
// Usage: node --env-file=.env --import tsx scripts/move-into-hq.ts --namespace prod --hq <id> [--dry-run]
import { openStore, readFlags, required, runCommand } from "./lib/commandLine";
import { moveIntoHq } from "./lib/moveIntoHq";

const USAGE =
  "usage: move-into-hq --namespace <ns> --hq <id> [--dry-run]\n" +
  "  --namespace (prod, dev, …) is the Supabase side and has no default.\n" +
  "  --hq is the id in the HQ's own address. The HQ must be new: anything added or edited in it stops the move,\n" +
  "  also a band cover photo.";

runCommand("move", USAGE, (argv) => {
  const flags = readFlags(argv, ["namespace", "hq"], ["dry-run"]);
  const namespace = required("namespace", flags.namespace);
  const hq = required("hq", flags.hq);
  const dryRun = flags["dry-run"];
  return {
    label: `supabase (namespace ${namespace}) → its HQ ${hq}${dryRun ? ", dry run" : ""}`,
    run: (log) => moveIntoHq(openStore("supabase", namespace), hq, { dryRun, log }),
  };
});

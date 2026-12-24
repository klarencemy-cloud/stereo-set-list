// What the scripts that work on a whole store share. They print counts and key names only, never a value.
import { blobsKV, type KV } from "../../netlify/functions/lib/kv";
import { supabaseKV } from "../../netlify/functions/lib/supabaseKV";
import type { MirrorReport } from "./mirror";

/** Reads `--name value` for each of `valued` and `--name` for each of `switches`. Throws on anything else. */
export function readFlags<V extends string, S extends string>(
  argv: string[],
  valued: readonly V[],
  switches: readonly S[],
): Partial<Record<V, string>> & Record<S, boolean> {
  const values: Partial<Record<V, string>> = {};
  const on = Object.fromEntries(switches.map((s) => [s, false])) as Record<S, boolean>;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const flag = switches.find((s) => a === `--${s}`);
    const name = valued.find((v) => a === `--${v}`);
    if (flag !== undefined) on[flag] = true;
    else if (name !== undefined) {
      const v = argv[++i];
      if (v === undefined || v.startsWith("--")) throw new Error(`${a} needs a value`);
      values[name] = v;
    } else throw new Error(`unknown argument ${a}`);
  }
  return { ...values, ...on };
}

/** `value` of the flag `--name`, which has no default. */
export function required(name: string, value: string | undefined): string {
  if (!value) throw new Error(`--${name} is required`);
  return value;
}

export type Backend = "blobs" | "supabase";

function need(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set`);
  return v;
}

export function openStore(backend: Backend, namespace: string): KV {
  if (backend === "blobs") return blobsKV({ siteID: need("NETLIFY_SITE_ID"), token: need("NETLIFY_AUTH_TOKEN") });
  return supabaseKV({ url: need("SUPABASE_URL"), secretKey: need("SUPABASE_SECRET_KEY"), namespace });
}

export interface Command {
  /** What is about to happen, to which store: printed before anything is read. */
  label: string;
  run(log: (line: string) => void): Promise<MirrorReport>;
}

async function run(usage: string, read: (argv: string[]) => Command): Promise<number> {
  let command: Command;
  try {
    command = read(process.argv.slice(2));
  } catch (e) {
    console.error(`${(e as Error).message}\n${usage}`);
    return 1;
  }
  console.log(command.label);
  const report = await command.run((line) => console.log(line));
  console.log(JSON.stringify(report, null, 2));
  return report.mismatches.length ? 1 : 0;
}

/**
 * Runs the command `read` makes of the arguments, or prints `usage` when it throws. The exit code is 1 when the
 * arguments are wrong, the command is refused or fails, or an item doesn't match its copy.
 */
export function runCommand(name: string, usage: string, read: (argv: string[]) => Command): void {
  // Sets the exit code and lets Node finish on its own. Calling process.exit() while fetch's
  // connections are still closing crashes Node on Windows (a libuv assertion, exit code 127),
  // which hides whether the copy worked.
  run(usage, read).then(
    (code) => {
      process.exitCode = code;
    },
    (e) => {
      console.error(`${name} failed: ${(e as Error).message}`);
      process.exitCode = 1;
    },
  );
}

export type Env = Record<string, string | undefined>;

/** A setting the site can't do without. The error names it, never its value. */
export function setting(env: Env, name: string): string {
  const value = env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

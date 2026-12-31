// Runs before every subagent starts. Blocks one whose model was left out, since it would
// silently run on the session's own model. The rule itself is in CLAUDE.md, "Agent skills".
import { readFileSync } from "node:fs";

// These can't take a model (fork), or have a small fixed job and a model of their own.
const EXEMPT = ["fork", "web-fetch", "claude-code-guide", "statusline-setup"];

const { tool_input: input = {} } = JSON.parse(readFileSync(0, "utf8"));
const { model, effort, subagent_type: type } = input;

let problem = "";
if (!EXEMPT.includes(type)) {
  if (!model) problem = "This subagent has no model.";
  else if (model === "sonnet" && effort !== "medium") problem = "A Sonnet subagent runs at medium effort here.";
}

if (problem) {
  console.error(
    `${problem} Start it again with model "sonnet" and effort "medium" if it builds, fixes, explores or tries the app out, ` +
      `or with model "opus" if it reviews, or takes over a problem Sonnet failed at twice. See "Agent skills" in CLAUDE.md.`,
  );
  process.exit(2);
}

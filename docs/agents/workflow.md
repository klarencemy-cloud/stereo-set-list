# Agent workflow

Two lanes, built only from the skills in `.agents/skills` (Matt Pocock's set). No custom agents: the skills start their own subagents.

## Lane 1: bugs

Describe the bug in plain words, or name its issue ("fix #12"). `diagnosing-bugs` builds a check that goes red on the bug before anything is fixed, and the fix keeps a regression test. If no failing check can be built, it stops and asks you. The agent may commit, push and open the PR on a `fix/<slug>` branch without asking. It never merges.

## Lane 2: features

Every skill here is user-invoked, so you type each one.

**Small change** (one session):

```
/grill-with-docs  ->  /implement
```

**Big change** (several sessions):

```
/grill-with-docs  ->  /to-spec  ->  /to-tickets  ->  /implement-spec
```

`/implement-spec` builds the whole spec on one integration branch. To drive tickets by hand instead, run `/implement #<ticket>` per ticket and `/clear` between them.

On the small-change route, the agreed decisions are the spec: once grilling ends, save them to `docs/superpowers/specs/<date>-<topic>.md`, and update that file whenever a decision changes. `code-review` reads it from there.

`/implement` builds, commits to the current branch, then reviews and commits any fixes on top, so start it on a branch of its own. Opening a PR isn't one of its steps, but the agent may push and open one (`pr` writes the text) without asking. It never merges.

`/implement-spec` runs the tests and `code-review`; the CLAUDE.md rule adds `npm run build` before any PR, and CI runs both on every PR into `main`.

**Rule of thumb:** if the work needs more than one session, or splits into more than about 3 separate pieces after grilling, use `/to-spec` -> `/to-tickets` -> `/implement-spec`. Otherwise `/implement`.

## Which skill does what

| Skill | Kind | What it does |
|---|---|---|
| `/grill-with-docs` | you type | Interview that sharpens a plan; writes `GLOSSARY.md` and ADRs as it goes |
| `/to-spec` | you type | Turns the conversation into a spec issue, no interview |
| `/to-tickets` | you type | Splits a spec into tracer-bullet tickets with blocking edges |
| `/implement` | you type | Builds one change or ticket, test-first, without opening a PR |
| `/implement-spec` | you type | Builds the whole spec on one integration branch with parallel subagents |
| `/triage` | you type | Moves issues through triage labels. Only you run it |
| `diagnosing-bugs` | model | Builds a failing check, then hypotheses, fix, cleanup |
| `tdd` | model | Red-green loop |
| `code-review` | model | Standards and Spec review of a diff, two parallel subagents |
| `pr` | model | PR body template |
| `ask-matt` | you type | Router: asks which skill fits |

## Sessions

- At most 2-3 sessions open at once. More than that and you stop knowing what each is doing.
- Name each session after its issue (`/rename #42 setlist-duplicates`), so you can find it again.
- One session per issue. `/clear` between tickets.

## Windows setup

`.claude/skills` is a committed symlink to `../.agents/skills`, so cloud sessions get the skills. Git on Windows checks a symlink out as a plain text file, so each Windows clone needs one step, from the repo root:

```powershell
powershell -ExecutionPolicy Bypass -File scripts/setup-skills.ps1
```

It deletes the folder or text-file stand-in at `.claude/skills` (if it isn't a real link), makes a junction to `.agents/skills`, and prints what it did. No admin needed. Anything that was in an old `.claude/skills` folder stops loading. Check it worked by typing `/` in Claude Code and looking for `/grill-with-docs` and `/implement`.

Git will then show `.claude/skills` as modified (the junction versus the committed symlink). Don't commit that.

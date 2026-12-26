---
name: build-it-boi
description: "Take an agreed plan or ticket to an open PR: branch, build, checks, code review, fixes. Run it after /grill-with-docs."
disable-model-invocation: true
---

Take the plan agreed while grilling (`/build-it-boi`) or a ticket (`/build-it-boi #N`) to an open PR. Run every step below without stopping for approval between them. This skill is user-invoked, so it only chains **model-invoked** skills (`domain-modeling`, `tdd`, `code-review`, `pr`).

Typing `/build-it-boi` is the user's explicit go-ahead to commit, push and open one PR, on that feature's branch only. **Merging stays with the user: never merge, never enable auto-merge.** The user's own rules in `CLAUDE.md` and memory still apply, including any "no attribution lines" rule.

1. **Pin the spec.** For `/build-it-boi #N`, the issue is the spec: read it as `docs/agents/issue-tracker.md` says and state its title. Otherwise it is what was agreed while grilling: save it to `docs/superpowers/specs/<date>-<topic>.md` if it isn't there yet. If there is neither an issue nor an agreed plan, ask what to build. Done when every agreed decision is written in the spec.

2. **Branch.** If the current branch was made for this feature, stay on it. Otherwise `git fetch` and create `feat/<slug>` from `origin/main`, carrying over the spec, `GLOSSARY.md` and ADR edits that grilling left uncommitted. Leave any unrelated uncommitted change out of every commit, and tell the user about it; if it blocks the switch, ask. Then read `.agents/skills/build-it-boi/SKILL.md` again from the branch and follow that text from here on: this one was loaded before the switch and may be an older version.

3. **Record the decisions.** Call the Skill tool with "domain-modeling" and check the spec against the docs, however the plan was made: a ticket or a plain `/grilling` may never have touched them.
   - **Glossary:** compare every domain term the spec adds or changes with `GLOSSARY.md`, and add or reword the entries that don't match.
   - **ADRs:** test every decision in the spec against that skill's three conditions, and write an ADR for each one that meets all three and has none yet. Typing `/build-it-boi` is the user's yes, so write it instead of offering it.

   Commit the spec with these docs. Done when every term and every decision has been checked, and you have noted the outcome for the PR: what grilling or this step added, or "no ADR needed" with the reason.

4. **Build.** Call the Skill tool with "tdd". Choose the test seams yourself from the spec and name them in the PR. Commit in small commits. Done when every line of the spec is built.

5. **Verify.** Run `npm test` and `npm run build`, plus `npm run check:covered` when the diff changes anything on screen. Fix what fails and re-run until all pass.

6. **Review.** Go round until a review of the last commit brings nothing to fix:
   1. **Review the whole diff afresh.** Call the Skill tool with "code-review", with `origin/main` as the fixed point and the spec from step 1. Start new reviewers every round, and ask them for every finding however small, with no word limit. Give them only the diff, the standards and the spec: a reviewer told what is "already settled" can't tell you that you settled it wrong.
   2. **Settle every finding. Fixing is the default**, judgement calls included: "minor" and "optional" are the reviewer's labels, and you still decide.
      - **Fixed:** everything that isn't rejected or open. Reproduce a claimed bug first. This includes a small fix in code the feature doesn't touch, and any comment or doc (`CLAUDE.md` too) that the change made untrue.
      - **Rejected:** only with proof. Either you tried to reproduce it and couldn't, or the fix would break a documented rule, the spec or a decision of the user, or you can name the concrete harm it does to the code. "Taste", "no lasting effect", "harmless" and "it was like that before" are not proof: fix those.
      - **Open:** only the user can decide it, or the fix is a rework of its own. Word it as a question the user can answer with yes or no.
   3. **Raised again after you rejected it?** Fix it, unless the proof was a failed reproduction or a broken rule, spec or decision, and still holds.
   4. If you fixed anything, commit, repeat step 5 and start the next round.

   Done when a round ends with every finding rejected or open. After a fourth round, fix what it found, repeat step 5 and go on, and say in the PR that those last fixes weren't reviewed.

7. **PR.** Call the Skill tool with "pr" for the body, push the branch, and run `gh pr create`. The body also carries the glossary and ADR outcome from step 3, the real results from step 5, the rejected and open findings with reasons, and `Closes #N` when there is an issue.

   Then wait for GitHub's own checks (`gh pr checks --watch`): its machines have other fonts and speeds, so a check can pass here and fail there. Fix what fails, repeat step 5 and push. Done when every check on the PR's last commit passes. Give the user the PR link, the open questions, and what they should try by hand.

## Surviving a compaction

The conversation may be compacted at any point in a run. Keep a progress file at `<git dir>/build-it-boi-<slug>.md` (`git rev-parse --git-dir`; git never commits what is in there), and update it at the end of every step and after each finished piece of the build. It holds: the spec path or issue, the branch, the step you are on, what is built and what is left, the glossary and ADR outcome, the review rounds used, and every rejected or open finding with its reason.

After a compaction, read that file, the spec, `git status` and `git log origin/main..HEAD`, then carry on from the step it names without asking the user. Delete the file once the PR's checks pass.

## Stopping early

Stop early, and leave the branch as it is, only when: the spec contradicts itself or lacks a decision only the user can make; the work turns out to be a big change (see the rule of thumb in `docs/agents/workflow.md`); or a check still fails after real attempts to fix it. Say which it was and show the output. Never open a PR with a failing check; if one fails only on GitHub and you can't fix it, say so first, before anything else about the PR.

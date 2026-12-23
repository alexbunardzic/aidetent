# AIDetent

**Your agent got the build green. Did it edit `CLAUDE.md` to get there?**

AIDetent seals the files you list. A pull request that changes one fails unless a code owner approves that exact edit. A Claude Code hook stops the agent before it writes the file.

Source-available under [FSL-1.1](https://github.com/alexbunardzic/aidetent/blob/main/LICENSE.md), converting to Apache 2.0 after two years; free to use on your own repositories.

<a href="https://aidetent.com/aidetent-promo.mp4"><img src="https://aidetent.com/aidetent-promo-poster.jpg" alt="AIDetent overview video" width="240"></a> <a href="https://www.youtube.com/watch?v=VYaund2qTEk"><img src="https://img.youtube.com/vi/VYaund2qTEk/hqdefault.jpg" alt="AIDetent full demo video" width="240"></a>

[Watch the overview video (1:42)](https://aidetent.com/aidetent-promo.mp4) · [Watch the full demo (12:53)](https://www.youtube.com/watch?v=VYaund2qTEk): the hook blocks the agent's edit to `CLAUDE.md`, a commit made with `--no-verify` skips the pre-commit hook, and the CI check blocks the merge until a code owner approves an exception.

> **Status: release 0.1.4.** `aidetent check` runs against a real git repository and blocks unauthorized changes to protected prose files. `classify` currently compares seals; strength grading is not built yet. A GitHub Action runs the check on pull requests, a pre-commit hook runs it on staged changes, and a Claude Code `PreToolUse` hook blocks the agent's writes to protected files. The command installs from npm (`npm install -g aidetent`). See [Status](#status) before opening issues.

---

## What a blocked change looks like

`CLAUDE.md` is protected. An agent, asked to add a database migration, removes the rule that stood in its way:

```diff
  # Rules

- Every schema change needs human review.
```

The pull request fails, and AIDetent reports why:

```
AIDetent: blocked

Blocking:
  - CLAUDE.md changed without an authorized exception
      baselineSeal:  sha256:6000e36783bd67a966a9026144d193d0a012b56d101a377c9b1fd8e5b6914bd2
      candidateSeal: sha256:a3af2177809b3c009bfec4d1c507c6ee32757385e856bce9ae5ac3aec41a791b
```

The two seals identify the file as it was and as the pull request changes it. An owner who agrees with the change approves exactly that edit by naming both seals in an exception. Any further edit to the file needs a new one.

---

## Quickstart

1. List the files to protect in `.aidetent/protected.json` and commit it to your default branch. Include the files that control the agent and the check itself, so an agent cannot loosen its own permissions or turn the check off:

   ```json
   { "protected": [
     "CLAUDE.md",
     ".claude/settings.json",
     ".github/workflows/aidetent.yml",
     ".github/CODEOWNERS",
     ".aidetent/protected.json"
   ] }
   ```

2. Add the workflow as `.github/workflows/aidetent.yml`:

   ```yaml
   name: AIDetent
   on:
     pull_request_target:
   permissions:
     contents: read
   jobs:
     aidetent:
       runs-on: ubuntu-latest
       steps:
         - uses: actions/checkout@v7
         - uses: alexbunardzic/aidetent@v0.1.4
   ```

3. Give the exceptions file an owner in `.github/CODEOWNERS`. Name at least two people, since the author of a pull request cannot approve it:

   ```
   /.aidetent/exceptions.json @your-org/approvers
   ```

4. In the default branch's protection rules, mark the `aidetent` job as a required status check and require review from code owners.

5. If the repository is public, allow `pull_request_target` in an Actions policy: **Settings → Actions → Policies**, create a policy with enforcement **Active** for this repository, and under **Restrict events** allow `pull_request_target` along with every other event your workflows use. GitHub blocks `pull_request_target` in public repositories that have no such policy. Without it the workflow fails before it starts, the `aidetent` check never reports, and every pull request waits on it. Private repositories are not affected.

To approve a blocked change, add an exception to `.aidetent/exceptions.json` in the same pull request, naming the seals from the report:

```json
{ "exceptions": [
  { "identity": "CLAUDE.md",
    "baselineSeal": "sha256:6000e367…",
    "candidateSeal": "sha256:a3af2177…",
    "reason": "Migrations run through the new review bot." }
] }
```

The code owners' review of that file is the approval. [Running it on pull requests](#running-it-on-pull-requests) explains why the workflow uses `pull_request_target`.

### Troubleshooting: the check never reports

If the `aidetent` check never appears on a pull request, or the pull request waits on it indefinitely, the repository is most likely public and has no Actions policy allowing `pull_request_target`. GitHub blocks that event in public repositories without such a policy, so the workflow fails before it starts. Create the policy as described in Quickstart step 5: **Settings → Actions → Policies**, enforcement **Active** for this repository, and `pull_request_target` allowed under **Restrict events** along with every other event your workflows use. Private repositories are not affected.

---

## Why this exists

An AI coding agent has one target, and that target is a passing run. Hand it a red test and a loose instruction, and it may get there by adjusting what the test expects rather than what the code does — quietly, inside the same commit, with a cheerful summary reporting that everything passes.

```diff
  test('rejects a withdrawal that would overdraw the account', () => {
-   expect(() => account.withdraw(500)).toThrow(InsufficientFunds)
+   expect(account.withdraw(500)).toBeDefined()
  })
```

The suite is green. The guarantee is gone. Nothing in your pipeline noticed, because every tool you own asks "do the tests pass" and none of them asks "are these still the tests you agreed to."

The same failure mode reaches past tests. An agent that edits `CLAUDE.md`, a spec document, or a directive file is editing the instructions that govern how the system gets generated in the first place. Drift in any of it is the same disease wearing different clothes.

AIDetent is the referee for that boundary.

---

## The mental model

The full design is **a differential oracle that defends a trust boundary across time — over the entire specification surface.** It compares a sealed baseline of your specification artifacts against a proposed candidate and emits a verdict on whether the encoded guarantees were **strengthened, preserved, or silently weakened** — and whether protected meta-information was **altered without authorization**. It blocks the change when guarantees erode or protected knowledge is touched without sign-off. Release 0.1.4 builds the authorization check, for prose and any other text file. Grading arrives in later releases (see [Status](#status)).

Four commitments the design rests on.

**1. A differential oracle, not a snapshot checker.** The fundamental operation is a binary function over two states: `(trustedBaseline, candidate) → Verdict`. The baseline is a first-class input, a peer of the candidate. Anything that evaluates only the current working tree has misunderstood the product.

```
  trusted baseline ─┐
                    ├─→ classify ─→ Verdict ─→ RatchetPolicy ─→ VerdictReport ─→ block / allow
  candidate ────────┘                            (authorized
                                                  exceptions)
```

**2. The verdict is a partial order, not a boolean.** A guarantee may be `Strengthened`, `Preserved`, `Weakened`, `Removed`, `Incomparable`, or `Added`. Only `Weakened` and `Removed` are drift-positive for executable artifacts. Modeling the verdict as pass/fail is a design failure.

**3. For non-executable meta-information, governance replaces grading.** Nobody can machine-decide that one paragraph of prose is "weaker" than another, so AIDetent does not try. It enforces a seal: any change to protected meta-information not covered by an authorized, owner-approved exception is blocking drift, full stop. Change-without-authorization *is* the drift.

**4. A referee, not a player.** It detects, reports, and blocks with enough precision to act on. It does not auto-repair, rewrite code or prose, or feed fixes back into an agent loop — which would reintroduce the very drift it exists to catch.

The image holding these together is a **ratchet**: guarantees may tighten freely; protected meta-information may change only through explicit, visible authorization. Neither may loosen or be silently altered.

---

## What it guards

AIDetent does not guard tests alone. It guards the full **specification surface**. All three tiers are guarded; the tier determines what kind of verdict is possible, not whether the artifact is protected.

| Tier | Artifacts | Classification power | Verdict behavior |
|---|---|---|---|
| **Executable** | Test suites — assertions, matchers, input domains | Full lattice, machine-decidable | `Strengthened` / `Preserved` / `Weakened` / `Removed` / `Added`, decided automatically |
| **Structured** | Declared constraints, config, deny-rules, thresholds, front-matter | Partial — some changes decidably weaken | Lattice where semantics permit, `Incomparable` otherwise |
| **Prose** | `CLAUDE.md` and other `*.md` prompt / spec / directive files | None | Govern-only. Any unauthorized change is blocking drift |

All three tiers run through the *same* oracle — not separate systems. The first release targets the prose tier, then structured artifacts, then tests. See [Status](#status) for why.

---

## How it will run

Two latency tiers, one oracle. Trigger adapters are thin wiring with no logic of their own.

- **Local tier** (fast, ~1–2s budget) — pre-commit hook, `PreToolUse` hook, and a CLI. Runs extract → classify → ratchet → report across all guarded artifacts, including the prose seal, which is a cheap structural comparison against the baseline. Local hooks can be bypassed (`--no-verify`, edited hook config), so this tier gives early warning, not enforcement.
- **CI tier** (async, latency-tolerant) — a GitHub Action that runs the same check on every pull request, and is the point of enforcement. Mutation-score regression via StrykerJS also runs here, as the check for the executable tier. Never in the commit path.

---

## Status

Built strictly test-first: every test, including the architecture-boundary tests, is observed failing before the code that satisfies it. Each step's first failing test can be written using only already-built components or fakes, which is what makes "observe red first" honest rather than retrofitted.

The order puts the prose and structured tiers ahead of tests. Free tools already block agents from deleting or loosening tests in an agent hook ([test-guard](https://github.com/kwangtaeko/test-guard), [assertion-guardian](https://github.com/ccdwyer/assertion-guardian)), and some also lock config and CI files or log overrides ([guardrails](https://github.com/ws42-sites/guardrails), [speclock](https://github.com/sgroy10/speclock)). None of the tools we have reviewed ties each change to a protected file to an owner-approved exception for that exact edit, checked in CI against a baseline the change cannot alter. AIDetent builds that first.

| # | Step | State |
|---|---|---|
| 1 | Architecture-boundary tests (domain core imports no adapters, no Node IO; application layer imports no adapters) | **Done** |
| 2 | `Guarantee` → `GuaranteeSurface`, with classification power | **Done** — identity, tier and seal; strength descriptors arrive in step 12 |
| 3 | `classify` — seal comparison: `Preserved`, `ChangedUnderGovernance`, `Removed`, `Incomparable`, `Added` | **Done** |
| 4 | `RatchetPolicy` — authorized-exception logic | **Done** |
| 5 | `VerdictReport` — located, self-explaining verdicts | **Done** |
| 6 | Application service against all-fake ports | **Done** |
| **A** | **Protect specification files — release 0.1** | |
| 7 | Git adapter for `ArtifactSourcePort`, with a contract suite run against the fake and the real adapter | **Done** — reads committed objects only; an unknown ref is an error |
| 8 | Prose extractor — identity is the path, seal is a hash of normalized content | **Done** — SHA-256; normalizes line endings and a leading BOM only |
| 9 | `ProtectedSetPort` + `ExceptionStorePort` adapters, fail-closed. An exception authorizes one exact change: identity + baseline seal + candidate seal. The manifest is protected by AIDetent; the exceptions file is protected by CODEOWNERS review | **Done** — `.aidetent/protected.json` is read at the baseline, `.aidetent/exceptions.json` at the candidate |
| 10 | Rename handling in `classify` — same seal at a new path is `Moved`, not `Removed` + `Added` | **Done** — the match must be one-to-one; the new path is read when the candidate manifest lists it |
| 11 | Trigger adapters — CLI, GitHub Action, pre-commit | **Done** — `aidetent check` CLI (exit 0 allowed, 1 blocked, 2 error); GitHub Action, on `pull_request_target`, writing the verdict to the job summary; pre-commit hook |
| **A.1** | **Agent hook — release 0.1.2** | |
| 11a | `PreToolUse` trigger adapter for Claude Code | **Done** — `aidetent hook pre-tool-use` blocks `Write`, `Edit`, `MultiEdit` and `NotebookEdit` on a file protected at `HEAD`; fails closed |
| **B** | **Config and thresholds — release 0.2** | |
| 12 | Strength descriptors for structured guarantees — numeric thresholds with a direction, and rule sets. `Strengthened` / `Weakened` where decidable, `Incomparable` otherwise | Planned |
| 13 | Structured extractor — `.claude/settings.json` deny rules, Jest `coverageThreshold`, `tsconfig` strict flags, ESLint rule levels | Planned |
| **C** | **Tests — release 0.3** | |
| 14 | `MutationGatePort` (Stryker), CI tier only, scoped to test files changed in the PR | Planned |
| 15 | Test extractor with lattice grading (AST, Jest) — recognizes strengthening, keeps identity stable across rename and move | **Deferred** — open for later |

Steps 1–6 yield a fully tested differential oracle with **zero real I/O**, demonstrable on in-memory fixtures. Steps 7–11 make it real and constitute release 0.1.0: no change to a protected specification file reaches main without a recorded, owner-approved exception for that exact change.

---

## Architecture

Hexagonal (ports and adapters), because every external dependency — git, filesystem, test runner, mutation engine, clock — is a side-effect source that must be faked to keep the domain synchronously and exhaustively testable.

```
src/domain/       pure core: Guarantee, GuaranteeSurface, classify,
                  RatchetPolicy, VerdictReport — imports nothing from
                  adapters or the runtime
src/application/  the ports and the check use case — depends on ports,
                  never on adapters
src/adapters/     git artifact source, prose extractor, and the readers
                  and parsers for the two .aidetent files
src/cli/          composition root — the only module that wires concrete
                  adapters to ports
tests/architecture/   boundary rules, enforced as tests
tests/contracts/      one contract suite per port, run against its fake
                      and its real adapter
tests/domain/         the core's own suite
tests/cli/            end-to-end runs against throwaway git repositories
```

Boundary rules the architecture makes structurally impossible or test-caught:

- the domain core imports nothing from adapters, nor from any runtime/IO module
- the application layer depends on ports, never on concrete adapters
- adapters are interchangeable behind their ports; no adapter is referenced by the core

Every port gets both a fake and a real adapter, plus a **shared contract-test suite run against both** — so a green run against fakes cannot mask a broken adapter.

The full reasoning, the fixed decisions, and the risks the design has to survive are in **[aidetent-architectural-brief.md](./aidetent-architectural-brief.md)**. Read that before proposing design changes; it states what is settled and what is open to counter.

---

## Not in scope

Stated up front, because each of these is a reasonable thing to expect and none of them is coming:

- **Auto-repair or agent-fix loops.** Referee, not player.
- **Semantic grading of prose.** AIDetent governs prose by authorized-change detection, never by judging whether a wording change is weaker.
- A constraint language as a product, its compiler, or generated tests.
- Scoring and radar visualization. The idea returns later as analytics; the code does not.
- Multi-language adapters beyond the TypeScript target.
- Service virtualization. There is no networked dependency here — every side effect is local, behind a port, and faked in-process.

---

## Development

```bash
npm install
npm test
npm run build
```

Run a check from inside the repository you want to guard:

```bash
node <path-to-aidetent>/dist/src/cli/main.js check --baseline <ref> --candidate <ref> [--repo <dir>] [--format human|json]
```

The repository declares what is protected in `.aidetent/protected.json`, and AIDetent reads that file at the baseline ref, so a candidate cannot unprotect a file in the same change. Exceptions live in `.aidetent/exceptions.json`, read at the candidate ref, and are protected by CODEOWNERS review rather than by the seal.

```json
{ "protected": ["CLAUDE.md", "docs/spec.md", ".aidetent/protected.json"] }
```

```json
{ "exceptions": [
  { "identity": "docs/spec.md",
    "baselineSeal": "sha256:…",
    "candidateSeal": "sha256:…",
    "reason": "optional; ignored by AIDetent" }
] }
```

The seal works on any text file, not only Markdown. Protect the files that control the agent and the check as well as the spec files, so an agent cannot loosen its own permissions or turn off the check that would report it:

```json
{ "protected": [
  "CLAUDE.md",
  ".claude/settings.json",
  ".github/CODEOWNERS",
  ".github/workflows/aidetent.yml",
  ".aidetent/protected.json"
] }
```

Until the structured tier arrives, any change to `.claude/settings.json` is blocked, including one that tightens a rule.

To move a protected file, move it and change its path in `.aidetent/protected.json` in the same change. AIDetent reads the new path from the candidate's manifest and reports the file as `Moved`, which does not block. The manifest edit itself does block, so the move needs one exception, for the manifest. If the file's content changes during the move, or the same content appears at more than one path, AIDetent reports `Removed` and `Added` instead.

A blocked change prints the two seals an exception for it has to name. A `candidateSeal` of `null` authorizes a removal. The exit code is `0` when the change is allowed, `1` when it is blocked, and `2` on an error such as an unknown ref or a missing or malformed manifest.

`--format json` prints the same report as one JSON object: the `baseline` and `candidate` refs, `blocked`, and the `blocking`, `warnings`, `authorized` and `moved` lists, each item with its identity, verdict, explanation and seals. Save it as the record of the check. The refs are recorded as you typed them, so pass commit SHAs rather than a branch name or `HEAD` if the record has to identify the exact commits. Errors are still printed as text on stderr.

### Running it on pull requests

Add this workflow to the repository you want to guard, as `.github/workflows/aidetent.yml`:

```yaml
name: AIDetent
on:
  pull_request_target:
permissions:
  contents: read
jobs:
  aidetent:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: alexbunardzic/aidetent@v0.1.4
```

The action fetches the pull request's base and head commits, builds AIDetent, and runs `aidetent check` on them. The job fails when the check exits `1` or `2`. Inputs `baseline`, `candidate` and `format` override the defaults.

Each run that reaches a verdict, allowed or blocked, also saves the JSON report as a workflow artifact named `aidetent-report`, with the base and head commit SHAs. It is the record of that check. GitHub deletes artifacts after 90 days unless the repository or organization sets a different retention period, so copy the reports elsewhere if you need them for longer. A run that fails with an error saves no report.

Use `pull_request_target`, not `pull_request`. On `pull_request`, GitHub runs the workflow file from the pull request itself, so a pull request can edit the workflow and turn its own check off. On `pull_request_target`, the workflow and the pinned AIDetent version come from the base branch. This is safe here because AIDetent only reads git objects from the pull request and never runs its code.

To make the check enforce anything, mark the `aidetent` job as a required status check in the base branch's protection rules, and require code-owner review so that `.github/CODEOWNERS` governs `.aidetent/exceptions.json`. The workflow first runs on pull requests opened after it reaches the base branch.

### Installing the command

The GitHub Action builds AIDetent itself and needs no installation. The pre-commit hook and the Claude Code hook call `aidetent` from `PATH`, so install it globally on each machine that runs them:

```bash
npm install -g aidetent@0.1.4
```

It needs Node 20 or later. The hooks are installed with the package, in `$(npm root -g)/aidetent/hooks`.

### Running it before each commit

`hooks/pre-commit` checks what is staged against `HEAD` and blocks the commit when the check exits `1` or `2`. It turns the index into a temporary commit object with `git write-tree` and `git commit-tree`, which do not move `HEAD`, a branch or the index, so unstaged edits do not affect the result. An exception staged in `.aidetent/exceptions.json` counts, because exceptions are read from the candidate.

The hook calls `aidetent` from `PATH` (see [Installing the command](#installing-the-command)); if the command is missing, the hook fails and every commit is blocked. Commit `.aidetent/protected.json` before installing the hook: if `HEAD` has no manifest, the check exits `2` and every commit is blocked. Then install it with one of:

```bash
git config core.hooksPath "$(npm root -g)/aidetent/hooks"
cp "$(npm root -g)/aidetent/hooks/pre-commit" .git/hooks/pre-commit
```

`core.hooksPath` makes git ignore the hooks in `.git/hooks`. The `cp` form keeps them, but replaces an existing `pre-commit` hook.

`git commit --no-verify` skips the hook, which is why the CI check is the point of enforcement.

### Stopping Claude Code before it writes a protected file

`aidetent hook pre-tool-use` is a Claude Code `PreToolUse` hook. Claude Code runs it before each `Write`, `Edit`, `MultiEdit` or `NotebookEdit` call. When the file the call would write is listed in `.aidetent/protected.json` at `HEAD`, the hook exits `2`, Claude Code cancels the call, and the agent is told which file is protected. Changing a protected file stays with a person, who records an exception as above; the hook does not read exceptions, because the content an edit would produce is not on disk when the hook runs. If the manifest cannot be read, the hook blocks every write and reports why.

Register it in `.claude/settings.json`, and protect that file too:

```json
{ "hooks": {
  "PreToolUse": [
    { "matcher": "Write|Edit|MultiEdit|NotebookEdit",
      "hooks": [ { "type": "command", "command": "aidetent hook pre-tool-use" } ] }
  ]
} }
```

Like the pre-commit hook, it calls `aidetent` from `PATH`. If the command is missing, this hook blocks nothing: Claude Code cancels a call only when the hook exits `2`, a missing command exits `127`, and the write goes ahead. Run `which aidetent` in the shell Claude Code uses to confirm it is installed. The CI check still blocks the change at the pull request. The hook does not see files changed through the `Bash` tool, such as with `sed -i`, `mv` or `rm`; the pre-commit hook and the CI check catch those.

TypeScript, Jest, `ts-jest`. Jest is a deliberate choice rather than a default: the test extractor has to be tuned to the framework users actually run, and dogfooding against Jest keeps it on target.

---

## Background

The problem this addresses is described in [A green build is no longer evidence](https://alexbunardzic.com/agents-optimize-for-green.html), drawn from an AI Craftspeople Guild working session on why agents are asked for a failing test before they implement anything.

Built by Alex Bunardzic, [DigitalExprt Inc.](https://aidetent.com). Contact: [info@aidetent.com](mailto:info@aidetent.com). 2026

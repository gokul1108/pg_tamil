# pg_tamil | Multi-model agent orchestration

**Status** Freeze candidate 6 (CR-1 to CR-7) · **Applies to** every task in [`phases.md`](phases.md) · **Owner** Orchestrator (Opus 5.5)

This file says who does what, in which order, and how work moves from a task brief to a merged commit. The phases file says *what* to build. This file says *how the agents build it*.

## 1. Agent roster

| Role | Model | How it runs | Writes | Never does |
|---|---|---|---|---|
| **Orchestrator** | Opus 5.5 (the main session) | Interactive session in the repository root | `specs/`, root files (workspace manifests, lockfiles, toolchain, CI, `docker/`), merge commits, small review fixes | Implement a whole task itself while implementers are free, except tasks assigned to Lane O |
| **Advisor** | GPT 6.3 Astra | `delegate_task` → provider `codex`, model `gpt-6.3-astra`, `reasoningEffort: xhigh` at gates, `high` otherwise, role `review` or `design` | Advice memos (returned text) | Edit files or approve its own suggestions |
| **Implementer** | Opus 5.5 | `delegate_task` → provider `claudeAgent`, model `claude-opus-5-5`, `effort: high`, role `implementation`, `isolation: "worktree"` | Code, tests and docs inside its task's owned paths; commits on its task branch | Touch `specs/`, root files, other lanes' paths or `main`; push to any remote |
| **Reviewer** | Gemini 4 Neon | `delegate_task` → provider `antigravity`, model `gemini-4-neon`, `thought_level: high`, role `review`, `isolation: "shared"`. Always a fresh run | A review verdict (returned text) | Edit files; review fixtures it authored |
| **Test author** | Gemini 4 Neon | Same provider, role `test`, `isolation: "worktree"`. A separate run from any reviewer run | Fixtures only, from `contracts.md` and the oracle alone | Read the implementation; review code |
| **Project owner** | Human | Answers in this thread | Licences, credentials (through the secret mechanism), billable Neon operations, reader recruitment, `--final` authorization, gate sign-off | — |

Why these models:

- **Opus implements.** It carries the most context and handles long TDD loops well.
- **Gemini 4 Neon reviews and writes independent fixtures.** A different model family catches different mistakes. Fixtures written without seeing the code act as an independent oracle.
- **GPT 6.3 Astra advises.** It is a third model family, used sparingly at decision points so that its judgement stays independent of day-to-day work.

## 2. Lanes and file ownership

Each task works in exactly one lane. Two concurrent tasks never own the same path.

- **Parallel tasks in one lane.** Two tasks in the same lane may run in the same wave when their file lists in `phases.md` are disjoint. Examples are T3.1 and T3.2, and T4.1b and T4.2b.
- **Shared module files** such as `crates/*/src/lib.rs` re-exports. The second task to merge appends its lines, and the orchestrator resolves any conflict.
- **Root files** are `Cargo.toml` at the root, `pnpm-workspace.yaml`, `package.json` at the root, lockfiles, `rust-toolchain.toml`, `.github/**` and `docker/**`. The orchestrator owns them.
  - An implementer may add a dependency or a workspace member its task needs. It does so in a separate `build(root): …` commit on its task branch, so that its own verification runs, and lists that commit under `ROOT_CHANGES`.
  - The reviewer reviews those commits with the task. The orchestrator resolves lockfile conflicts in the candidate merge.
  - `.github/**`, `docker/**` and the toolchain change only through the orchestrator.
- **Ownership exceptions.** Each exception is also written on its task. While a task holds an exception, no other task that owns those paths runs in the same wave.

  | Task (lane) | Extra paths it owns while it runs |
  |---|---|
  | T4.3 (A) | `bindings/wasm/src/lib.rs`, `bindings/wasm/ts/index.ts`, `bindings/wasm/test/parity.test.ts`, `bindings/wasm/test/rank.test.ts`, `crates/parity-gen/**` |
  | T5.2 (D) | `examples/thiruppugazh/lib/db/aliases.ts`, `examples/thiruppugazh/lib/db/test/aliases.test.ts` |
  | T6.3 (E) | `crates/parity-gen/**`, `bindings/wasm/scripts/parity.sh`, `benchmarks/thiruppugazh/baselines/src/runE.ts` |

| Lane | Scope | Owned paths |
|---|---|---|
| **A · Core** | Rust analysis | `crates/tamil-core/**`, `crates/tamil-search/**`, `resources/rules/**` |
| **B · Data** | SQL, importer, write path, candidate SQL, Neon docs | `sql/**`, `scripts/**`, `fixtures/editions/**`, `examples/thiruppugazh/importer/**`, `examples/thiruppugazh/lib/db/**` (except the T5.2 alias files), `examples/thiruppugazh/lib/search/candidates.ts`, `examples/thiruppugazh/lib/search/test/candidates.test.ts`, `docs/neon.md`, `benchmarks/thiruppugazh/reports/neon-latency.json` (from T5.3 on) |
| **C · Evaluation** | Harness, baselines, label tooling, reports | `benchmarks/thiruppugazh/harness/**`, `benchmarks/thiruppugazh/baselines/**`, `benchmarks/thiruppugazh/labels/tools/**`, `benchmarks/thiruppugazh/reports/**` (except `reports/neon-latency.json`, which Lane B owns from T5.3 on) |
| **D · Adapter and app** | WASM, parity, Next.js, search fixtures | `bindings/wasm/**` (including `scripts/parity.sh`), `crates/parity-gen/**`, `examples/thiruppugazh/app/**`, `examples/thiruppugazh/lib/**` except Lane B's paths, `fixtures/search/**` |
| **E · Native** | pgrx (phase 6), upgrade path | `crates/pg-tamil/**`, `docs/operations.md` (T8.1) |
| **T · Fixtures** | Independent fixtures (Gemini 4 Neon) | `fixtures/unicode/**`, `fixtures/keys/**`, `fixtures/queries/**`, `fixtures/ranking/**`, `fixtures/README.md` |
| **O · Orchestrator** | Specs, CI, root config, gate docs, label data | `specs/**`, `.github/**`, `docker/**`, root manifests and lockfiles, `README.md`, `docs/gates/**`, `benchmarks/thiruppugazh/labels/*.jsonl`, `benchmarks/thiruppugazh/labels/test.sha256`, `docs/en/**`, `docs/ta/**`, `docs/licences.md` (T8.3 and T8.4 are dispatched as Lane O tasks and touch only these docs paths) |

At most **3 implementers and 1 test author** run at the same time. Reviewer and advisor runs are read-only and do not count toward this limit. More parallelism produces merge churn on the shared files and gives no real speed-up for a single-engineer-sized project.

## 3. Task lifecycle

```mermaid
flowchart TD
    T["TODO in phases.md"] --> D["Orchestrator dispatches implementer<br/>(worktree from current main)"]
    D --> I["Implementer: TDD, verify, commit on task branch"]
    I --> R1{"Report: DONE or BLOCKED?"}
    R1 -->|BLOCKED| Q["Orchestrator answers from specs<br/>or escalates (§6)"]
    Q --> D
    R1 -->|DONE| V["Orchestrator re-runs the task's verify commands"]
    V -->|fail| D
    V -->|pass| N["Fresh Gemini 4 Neon run reviews the diff"]
    N -->|APPROVE| C["Orchestrator builds a candidate merge commit and runs CI on it"]
    N -->|CHANGES, small| F["Orchestrator fixes inline, re-verifies"]
    N -->|CHANGES, large| D
    F --> N2["Fresh review of the changed commits only"]
    N2 -->|APPROVE| C
    N2 -->|CHANGES| D
    C -->|green and main unchanged| M["Fast-forward main to the candidate, status updated"]
    C -->|main moved| C
    C -->|red| D
    N -->|Disputed twice| A["Advisor rules"]
    A --> D
```

Rules:

1. **Commit before dispatch.** Worktrees start from the parent's latest commit and leave out uncommitted edits. S0 commits `specs/` before the first dispatch. The orchestrator commits on `main` before every wave.
2. **One task, one branch, one worktree.** The branch is named `task/<ID>-<slug>`, for example `task/T1.2-letters`.
3. **The orchestrator verifies; it never trusts.** It re-runs each verify command from the task in the task's worktree before asking for review.
4. **Small fixes stay with the orchestrator.** A review finding that touches 20 lines or fewer and changes no interface is fixed inline. Anything bigger goes back to an implementer with the findings attached. **Every commit changed after a review is reviewed again** by a fresh reviewer run, limited to those commits.
5. **Merge through a tested candidate.** The orchestrator works in a scratch worktree.
   1. Create `merge/<ID>` from the current `main`.
   2. Run `git merge --no-ff task/<ID>-<slug>`. Its `build(root)` commits come with it, and the orchestrator resolves any lockfile conflict.
   3. Run the task's verify commands and the full CI suite on that commit.
   4. If everything is green **and `main` has not moved since step 1**, fast-forward `main` to the candidate. If `main` moved, rebuild the candidate from step 1.
   5. Mark the task ✅ in the `phases.md` index.
6. **A task is only done when it is merged.** Code that is approved but not merged does not unlock dependent tasks.
7. **No pushes.** Implementers and test authors never push. The orchestrator pushes only when the project owner asks.
8. **Root changes.** `build(root)` commits are part of the task branch. They are reviewed with it, and the candidate merge tests them.
9. **Independence.** A test author's fixtures are reviewed by the advisor at `high`, never by a Gemini run. Code is reviewed by a fresh Gemini run that has never seen the fixture author's context.

## 4. Dispatch waves

Tasks are dispatched in waves. A wave starts when all of its dependencies are merged. The waves follow three rules:

- at most 3 implementers plus 1 test author per wave;
- no task shares a wave with a task it depends on;
- the critical path (Lane A, then T3.7, then T4.x) goes first.

The full dependency graph is in `phases.md`.

**Before W0:** S0 (commit the specs, with the owner's approval), then **A1**. Nothing is dispatched before A1 is **GO**.

| Wave | Implementers (max 3) | Test author | Gate or human step after the wave |
|---|---|---|---|
| W0 | T0.1 scaffold (orchestrator) | — | — |
| W1 | T0.2 schema · T0.4 harness · T1.1 normalize | T1.4 Unicode fixtures | — |
| W2 | T0.3 importer · T1.2 letters · T3.3 skeleton | T3.0 key/query fixtures | — |
| W3 | T1.3 tokens · T4.2a candidate SQL · Q.2 label tooling | T4.0 ranking fixtures | — |
| W4 | T1.5 fuzz/runner · T3.1 compact · T3.2 roman | — | **G1** text core |
| W5 | T3.5 doc keys · T2.1 WASM · Q.3 κ tooling | — | — |
| W6 | T3.4 query plan · T2.2 parity · T2.3 Next.js smoke | — | **G2** adapter (Unicode parity) |
| W7 | T3.6 verified tiers · Q.4 split tooling · T0.5 Runs A–C (once H0 is done) | — | **G0** baseline (once H0 is done) |
| W8 | T3.7 WASM search exports | — | **G3 provisional** |
| W9 | T4.1a song write and stats · T4.3 ranking | — | — |
| W10 | T4.1b edits · T4.2b executor | — | **G3 final** (once Q.1 spellings exist) |
| W11 | T4.1c backfill | — | — |
| W12 | T4.4a search service | — | — |
| W13 | T4.4b HTTP route | — | Q.5 and Q.6 step 1 (split and test freeze) done |
| W14 | T4.5 Run D · T5.1 UI · T5.2 alias admin | — | **G4** decision (advisor `xhigh` and owner). Q.6 steps 2–3 (alias curation and freeze) start after T5.2 |
| W15 | T5.3 Neon (needs H1) · T5.4 report | — | **G5** reference app |
| W16–W21 | Only after G4 = GO: T6.1, then T6.2, then T6.3 (**G6**), then T8.1 and T8.3, then T8.2, then T8.4 | — | **G8** release |

Every wave has been checked against `phases.md`: no task shares a wave with a task it depends on. Two tasks of the same lane share a wave only when their files are disjoint. Every such case is listed here:

| Wave | Lane | Tasks |
|---|---|---|
| W2 | A | T1.2, T3.3 |
| W4 | A | T1.5, T3.1, T3.2 |
| W6 | D | T2.2, T2.3 |
| W7 | C | Q.4, T0.5 |
| W10 | B | T4.1b, T4.2b |
| W14 | D | T5.1, T5.2 |

 No task holding an ownership exception shares a wave with the owner of those paths. For example, T4.3 runs in W9 with no Lane D task.

Some tasks wait on human steps:

- **T0.5** needs H0. If H0 is late, T0.5 moves to the first wave after H0 that has a free slot. It must finish before T4.5.
- **T5.3** needs H1.
- **Workstream Q.** The human steps (Q.1 and Q.5) run alongside W1–W12. Tooling tasks (Q.2–Q.4) are dispatched in the waves shown.

## 5. Gates

A gate is a checkpoint that must pass before the next phase's tasks are dispatched. Lanes that don't depend on the gate keep going.

At each gate the orchestrator writes `docs/gates/G<n>.md`. It contains each exit test from `phases.md` with its command and output, CI links, open risks and any deviations from specs.

| Gate | Who signs | Pass condition |
|---|---|---|
| A1 Spec freeze | Advisor (`xhigh`) | Run after S0 and before W0. No critical or important findings remain open on `contracts.md`, `phases.md` and this file, and the three files agree with one another |
| H0 Licence and pilot | Project owner | Written redistribution terms for one edition. 20 songs in C16 format. 50 pilot labels in C17 format |
| H1 Neon | Project owner | Neon project created. The owner has signed off in writing on billable operations (branches, compute restarts, compute size). Supplied through `request_secret`: the owner, writer and reader connection URLs, `NEON_API_KEY` and `NEON_PROJECT_ID`. None of them ever appears in a file, log or report |
| G0 Baseline | Advisor | Runs A–C reproduce from an empty database, and the known misses are listed |
| G1 Text core | Fresh Gemini 4 Neon run (whole-lane review) and advisor | All Unicode fixtures pass, including the independent set. Fuzzing runs clean for 10 minutes |
| G2 Adapter | Advisor | WASM is byte-identical to native on the Unicode fixtures, the only fixtures that exist at G2. Later parity is checked at G3 and G6. A Next.js Node route loads the WASM in a production build |
| G3 Tanglish | Advisor | **Provisional**, after T3.7: the key and query fixtures and parity are green. **Final**, after T4.2b and before T4.5: at least 10 opening-line spellings from at least 5 readers, where each spelling has the opening line among its actual Branch C candidates (per-variant top 50, via `planQuery` then `fetchCandidates`) on the pilot corpus, **and** that candidate's `skeleton_distance_bp` is at most 3500 (`<<->` distance ≤ 0.35) (`phases.md`, "Gate G3 final") |
| G4 Decision | Advisor (`xhigh`) and project owner | All five criteria in `phases.md` T4.5 are met on the dev split. These are the D − C Hit@5 lower bound above 0 for both Tanglish and typo, candidate recall, the negative false-confident rate, opening-line Hit@1, and exact Hit@1. **NO-GO** stops phase 6 and triggers a re-plan |
| G5 Reference app | Fresh Gemini 4 Neon run (whole-branch review) and advisor | Search works locally and on a Neon branch. Three latency regimes are reported. Playwright end-to-end tests are green |
| G6 Native | Advisor | pgrx matches WASM byte for byte on PostgreSQL 16, 17 and 18 |
| G8 Release | Advisor and project owner | Install, upgrade, rollback and parity tests pass. The held-out test comparison meets the `phases.md` G8 thresholds and was run with the owner's recorded authorization. The licence audit is complete |

## 6. Escalation and change requests

| Situation | Route |
|---|---|
| Implementer is unsure how to read a spec | Implementer reports `BLOCKED` with the question. The orchestrator answers from `contracts.md` and the plan, and re-dispatches with the answer |
| The spec is silent or contradictory | The orchestrator drafts a change request (CR). The advisor reviews it. The orchestrator then edits `contracts.md` and bumps its change log |
| A contract must change after code depends on it | CR + advisor. Every affected task is listed and re-verified. Golden fixtures are regenerated with the oracle, not with the implementation |
| Reviewer and implementer disagree after two rounds | The advisor rules, and its ruling is final for that task |
| A decision is the project owner's (licence, cost, credentials, scope) | Ask in the thread. Credentials go through `request_secret`, never through chat or files |
| Gate fails | The orchestrator lists the failing exit tests and creates fix tasks. The advisor confirms the fix plan before re-dispatch |

A CR is a short section appended to `specs/changes.md` with these fields: ID, motivation, exact contract diff, affected tasks, advisor verdict, and date applied.

## 7. Prompt templates

The orchestrator fills these in. `{…}` marks a placeholder. Keep briefs self-contained: a delegated agent sees nothing of this conversation.

### 7.1 Implementer brief

```text
You are implementing task {ID} of pg_tamil in the git worktree you were given.

Read first, in this order:
  1. specs/phases.md: section "Global constraints" and the task "{ID}" (your full brief)
  2. specs/contracts.md: sections {C-refs}
  3. pg_tamil-architecture-plan.md: sections {plan-refs} (background only)

Rules:
- Work only inside your owned paths: {paths}. Do not edit specs/, CI, docker/ or the
  toolchain. If your task needs a dependency or workspace member, add it in a separate
  commit titled "build(root): ..." and list it under ROOT_CHANGES.
- TDD. Write the listed tests first, see them fail, implement, see them pass.
- Run every "Verify" command in the task. Paste their final output in your report.
- Commit on branch task/{ID}-{slug} with conventional commit messages. Never push.
  Never list an AI or agent as a contributor (no Co-Authored-By or "Generated with" lines).
- Credentials come from environment variables only. Never print, log or commit them.
- If the spec is ambiguous, stop and report BLOCKED with one precise question.
  Do not guess on anything that touches contracts.md.

Final report format:
STATUS: DONE | BLOCKED
BRANCH: task/{ID}-{slug} @ <commit sha>
FILES: <list>
VERIFY: <each command + last 20 lines of output>
DEVIATIONS: <none | list with reason>
ROOT_CHANGES: <none | build(root) commit shas + one-line reason each>
QUESTIONS: <none | list>
```

### 7.2 Reviewer brief (Gemini 4 Neon)

```text
Review task {ID} of pg_tamil. Do NOT edit files.

Diff: `git -C {worktree} diff main...task/{ID}-{slug}`
Task brief: specs/phases.md, task "{ID}"
Contracts: specs/contracts.md sections {C-refs}

Check, in priority order:
1. Every acceptance test in the task exists, is meaningful (not tautological), and passes.
2. Contract compliance: names, types, units, golden values, limits, error variants.
3. Determinism: no HashMap iteration order reaching output, no floats in scores or
   outputs, stable sorting, pinned dependencies.
4. Neon-safety (SQL/app tasks): no PREPARE, no session SET, no state held across
   requests, parameters bound by the driver.
5. Panics on any &str input, unbounded loops or allocation, missing input caps.
6. Scope: changes outside the owned paths {paths}.

Output exactly:
VERDICT: APPROVE | CHANGES
FINDINGS:
- [critical|important|minor] file:line: problem, then the concrete fix
(Empty FINDINGS with APPROVE is fine. No praise.)
```

### 7.3 Test author brief (Gemini 4 Neon)

```text
Write independent fixtures for task {ID} of pg_tamil, from specs/contracts.md
sections {C-refs} and specs/reference/keys_oracle.py ONLY. Do not open crates/,
bindings/, examples/ or sql/.

Produce {fixture paths} in the C17 format. Cover: every golden value in the
sections, every rule row in every table, and edge cases the tables imply
(empty input, rule at start/end of string, consecutive rule triggers, mixed scripts,
stray marks, non-NFC input). Compute key values with
`python3 -I specs/reference/keys_oracle.py` where it applies, and by hand from the
tables otherwise. Mark each case "source": "oracle" or "source": "hand".
The oracle and the contracts share assumptions, so include hand-derived adversarial
cases for every table. Where the oracle and contracts.md disagree, follow
contracts.md and list the disagreement in your report.

Commit on branch task/{ID}-{slug}. Never push. Never list an AI or agent as a
contributor (no Co-Authored-By or "Generated with" lines). Report STATUS, BRANCH, FILES, and the case
count per file.
```

### 7.4 Advisor brief (GPT 6.3 Astra)

```text
You are the technical advisor for pg_tamil. Do NOT edit files. Read-only.

Question type: {GATE G<n> | CHANGE REQUEST CR-<n> | DISPUTE on {ID} | DESIGN QUESTION}
Read: {files}
Context: {2–5 sentences: what was built, what is being decided}
Evidence: {gate doc path | CR text | both review rounds}

Answer with:
DECISION: GO | NO-GO | APPROVE | REJECT | <chosen option>
RATIONALE: <= 10 bullet points, each tied to evidence
REQUIRED CHANGES: <none | numbered list, each concrete>
RISKS TO WATCH: <= 5 bullets
```

## 8. Status tracking

- `specs/phases.md` has a task index table. The orchestrator is its only editor, and updates each task's status (⬜ todo, 🟦 dispatched, 🟨 in review, ✅ merged, ⛔ blocked) at every transition.
- Each delegated run's thread link goes in the index's "Run" column, so any task can be traced to its agent transcript.
- The orchestrator does not poll running agents. Completion notifications drive the next step.

## 9. Cost and quality controls

- The advisor is called only for these, roughly 15 calls for the whole project:
  - gates;
  - change requests;
  - disputes;
  - fixture-set reviews (T1.4, T3.0, T4.0);
  - the spec freeze.
- Each task gets one review pass. A second review happens only after a CHANGES verdict.
- A fresh Gemini 4 Neon run reviews each lane as a whole before G1, G3 and G5, to catch cross-task drift that per-task reviews miss.
- Golden values always come from `contracts.md` or the oracle, never from running the implementation and copying its output.
- A task never ends on `--no-verify`, skipped tests, `#[ignore]` or `.skip` without an entry in DEVIATIONS that the orchestrator accepts.

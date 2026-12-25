# pg_tamil implementation plan (phases file)

> **For agentic workers.** Agent roles, dispatch rules, waves and prompt templates are in [`orchestration.md`](orchestration.md). Steps use checkbox (`- [ ]`) syntax. Work test-first: write the failing test, run it, implement, run it again, commit. Implementers commit on their task branch and **never push**.

**Goal.** Build Thiruppugazh line and song search. It must find `முத்தைத்தரு பத்தித் திருநகை` from `muthai tharu pathi`, from exact Tamil, and from spacing, typo and புணர்ச்சி variants. It runs on managed PostgreSQL (Neon) through a shared Rust core compiled to WASM. A pgrx extension is a later option.

**Architecture.**

- **Core.** A deterministic Rust core with two crates. `tamil-core` handles Unicode, letters, tokens and spans. `tamil-search` handles keys, query plans and ranking.
- **Server.** The core is compiled to WASM and runs in a Next.js Node.js server.
- **Writes.** Keys are derived before the transaction opens. Source rows and derived keys are then written in one transaction.
- **Reads.** Candidates come from ordinary indexes: trigram GIN and GiST, on ASCII keys only. The core then ranks them and verifies spans.
- **Extension.** After the phase 4 decision gate, a pgrx wrapper exposes the same functions in SQL.

**Tech stack.**

| Area | Choices |
|---|---|
| Rust | Edition 2024, pinned toolchain, `unicode-normalization`, `wasm-bindgen`, `proptest`, `cargo-fuzz` |
| TypeScript | Node.js 24 LTS, pnpm 10, `vitest`, Playwright, Next.js App Router |
| Database | PostgreSQL 16–18 with `pg_trgm`, `btree_gist` and `btree_gin` |
| Pooling | PgBouncer in transaction mode, standing in locally for Neon's pooler |
| Neon | `@neondatabase/serverless` |
| Extension | pgrx (phase 6) |

**Spec.** Read both:

- [`../pg_tamil-architecture-plan.md`](../pg_tamil-architecture-plan.md): the design, revision 0.3.
- [`contracts.md`](contracts.md): the normative interfaces C1–C18.

Where they differ, `contracts.md` wins.

## Global constraints

- **Rust.** Edition 2024. The toolchain is pinned in `rust-toolchain.toml` at T0.1. `Cargo.lock` is committed.
- **Node.** Node.js 24 LTS and pnpm 10. TypeScript uses `strict: true` and ESM only. `pnpm-lock.yaml` is committed.
- **Orchestrator-owned files.** The orchestrator owns the root files: workspace manifests, lockfiles, `rust-toolchain.toml`, CI workflows and `docker/`.
  - An implementer may add a dependency or a workspace member its task needs. It does so in a separate commit titled `build(root): …` on its task branch, so that its own verification runs, and lists the commit under `ROOT_CHANGES`.
  - Those commits are reviewed like the rest of the task. The orchestrator resolves lockfile conflicts when it builds the candidate merge.
  - CI workflows and `docker/` change only through the orchestrator.
- **PostgreSQL.** CI runs versions 16, 17 and 18. The local default is 17. Databases are UTF-8. The only extensions are `pg_trgm`, `btree_gist` and `btree_gin`.
- **No floats** in any key, score, span or JSON output (C10).
- **Application SQL** never uses `PREPARE`, session `SET`, temporary tables or advisory locks (C15).
- **Spans.** Every JSON span carries `"unit"`. Native JSON (Rust tests, `fixtures/queries`, `fixtures/ranking`) uses `"byte"`. WASM, HTTP and parity output use `"utf16"`. WASM `verify` and `rank` accept either unit on input (C4, C12).
- **Limits** are exactly as in C1.
- **No panics.** No public Rust function panics on any `&str` (C12).
- **Next.js routes** that use the core declare `export const runtime = 'nodejs'`.
- **Licensing.** Code is Apache-2.0. Until H0 passes, fixtures hold at most 2 real lyric lines per song. Synthetic lines are marked `"synthetic": true`.
- **Network.** Tests use no network except the local Docker database. Neon is used only in T5.3.
- **Credentials** come from the process environment, supplied through the secret mechanism. Secrets and connection URLs are never committed, logged or printed in reports, and `.env*` is gitignored.
- **Golden values** come from `contracts.md` or `specs/reference/keys_oracle.py`, never from implementation output.

## Review focus

The spec implies these inputs, but ordinary tests miss them. Each one is pinned by a named test in the task that owns it.

| # | Input | Required behaviour | Test |
|---|---|---|---|
| 1 | Text pasted from websites with a decomposed vowel sign (`க\u{0BC6}\u{0BBE}`) or a ZWJ inside a word | Must match, and highlights land on whole letters of the original | `t3_6::pasted_decomposed_zwj_line_highlights_whole_letters` |
| 2 | Mixed-script queries such as `muthai தரு` | Must still be found, and must never claim the Compact tier | `t3_6::mixed_query_never_compact_tier` and `t4_4a::mixed_script_query_finds_opening_line` |
| 3 | A query of only a ubiquitous word, such as `பெருமாளே` | Must not flood results with confident hits | `t4_3::ubiquitous_term_alone_abstains` |
| 4 | The Neon pooler in transaction mode | Every request works when consecutive statements land on different server connections | `t4_2b::branches_work_through_pgbouncer_transaction_mode` |
| 5 | Two rules versions populated during a backfill, plus a stale revision, a non-lyric line, or another edition | None of them ever reaches a version 1 search of this edition | `t4_2a::isolation_*` |

---

## Task index

Status values are ⬜ todo, 🟦 dispatched, 🟨 in review, ✅ merged and ⛔ blocked. Only the orchestrator edits this table.

| ID | Task | Lane | Owner | Depends on | Status | Run |
|---|---|---|---|---|---|---|
| S0 | `git init`, commit specs and plan | O | Orchestrator | — | ✅ | 009fd5a |
| A1 | Spec freeze gate | — | Advisor | S0 | ✅ | changes.md, round 7 |
| T0.1 | Repository scaffold, CI, Docker | O | Orchestrator | A1 | ✅ | main session |
| T0.2 | Schema migrations, roles, locale gate | B | Opus 5.5 | T0.1 | ✅ | W1, review APPROVE |
| T0.3 | Edition importer and sample edition | B | Opus 5.5 | T0.2 | ✅ | GPT 6.3 Astra (owner, Opus limit); review fixes by orchestrator |
| T0.4 | Evaluation harness and statistics | C | Opus 5.5 | T0.1 | ✅ | W1, review fixes by orchestrator |
| T0.5 | Comparison Runs A–C | C | Opus 5.5 | T0.3, T0.4, H0 | ⬜ | |
| H0 | Licence, 20 songs, 50 pilot labels | — | Project owner | — | ⬜ | |
| H1 | Neon project, owner sign-off for billable operations, credentials | — | Project owner | — | ⬜ | |
| T1.1 | Search normalization and offset map | A | Opus 5.5 | T0.1 | ✅ | W1; perf fix by GPT 6.3 Astra (owner, Opus limit), checked by orchestrator |
| T1.2 | Tamil letters state machine | A | Opus 5.5 | T1.1 | ✅ | GPT 6.3 Astra (owner), review APPROVE |
| T1.3 | Tokens and span conversion | A | Opus 5.5 | T1.2 | ✅ | W3, review fix (Token Deserialize) by orchestrator |
| T1.4 | Independent Unicode fixtures | T | Gemini 4 Neon | T0.1 | ✅ | W1, advisor APPROVE; CR-9 |
| T1.5 | Fixture runner, property tests, fuzz | A | Opus 5.5 | T1.3, T1.4 | ✅ | W4, review APPROVE; units check and fuzz .gitignore by orchestrator |
| T2.1 | WASM binding: analysis exports | D | Opus 5.5 | T1.3 | ✅ | W5; Gemini and Astra CHANGES (same 2 findings), fixed by orchestrator |
| T2.2 | Native/WASM parity harness (Unicode functions) | D | Opus 5.5 | T2.1, T1.5 | ✅ | W6; Gemini and Astra CHANGES, fixed by orchestrator; parity CI job |
| T2.3 | Next.js Node route smoke test | D | Opus 5.5 | T2.1 | ✅ | W6; Gemini and Astra CHANGES, fixed by orchestrator; e2e CI wired |
| T3.0 | Independent key and query fixtures | T | Gemini 4 Neon | T0.1 | ✅ | W2, advisor APPROVE (162 cases, 0 mismatches) |
| T3.1 | `compact_ascii` (with index) | A | Opus 5.5 | T1.3 | ✅ | W4, review APPROVE; serde_json fixture parsing by orchestrator |
| T3.2 | `roman_key` (with provenance) | A | Opus 5.5 | T1.3 | ✅ | W4, review APPROVE; precedence test by orchestrator |
| T3.3 | `roman_skeleton` (with provenance) | A | Opus 5.5 | T0.1 | ✅ | W2 (early), review APPROVE; CR-8 |
| T3.5 | Document keys, song terms, `TermStats` | A | Opus 5.5 | T3.0, T3.1, T3.2, T3.3 | ✅ | W5; Gemini APPROVE, Astra CHANGES; native JSON and boundary test by orchestrator |
| T3.4 | Query plan and bounded variants | A | Opus 5.5 | T3.5, T3.0 | ✅ | W6; Gemini APPROVE, Astra CHANGES (elision join normalized by orchestrator) |
| T3.6 | Verified tiers and letter alignment | A | Opus 5.5 | T3.4 | ✅ | W7; Gemini and Astra CHANGES, fixed by orchestrator (KMP scans, required Option fields) |
| T3.7 | WASM search exports and parity | D | Gemini 4 Carbon | T3.6, T2.2 | ✅ | W8, [G3 provisional GO](../docs/gates/G3.md), [T3.7 · WASM search exports and parity](t3-thread://v2/0b9cc5c5-2b65-46a6-af82-cca1cb92fa12/thread:delegated-task:command%3Amcp%3Ac8b285e2-c603-4247-8825-02bb8e31dcac%3Adelegate-task%3Af7d9aa15-1e4d-4b68-826c-d06f80643029), [reviews](../docs/gates/G3.md#peer-review-follow-up) |
| T4.0 | Independent ranking fixtures | T | Gemini 4 Neon | T0.1 | ✅ | W3, advisor APPROVE (46 cases, 0 mismatches) |
| T4.1a | Rules registration, song write, term statistics | B | Main session | T3.7, T0.3 | ✅ | W9 a9093a3, [reviewed and verified](../docs/gates/G3.md#peer-review-follow-up) |
| T4.1b | Line edits with revision guard | B | Main session | T4.1a | ✅ | W10 40c45ea, [reviewed and verified](../docs/gates/G3.md#peer-review-follow-up) |
| T4.1c | Revision-safe backfill | B | Main session | T4.1a, T4.1b | ✅ | W11 3719caf, [reviewed and verified](../docs/gates/G3.md#peer-review-follow-up) |
| T4.2a | Candidate SQL files and plan tests | B | Opus 5.5 | T0.2, T0.3 | ✅ | GPT 6.3 Astra (owner), review APPROVE |
| T4.2b | Candidate executor | B | Main session | T4.2a, T4.1a, T3.7 | ✅ | W10 8d6ceb5, [reviewed and verified](../docs/gates/G3.md#peer-review-follow-up) |
| T4.3 | Ranking, highlighting, ranking parity | A | Main session | T3.6, T3.7, T4.0 | ✅ | W9 55ed638, [reviewed and verified](../docs/gates/G3.md#peer-review-follow-up) |
| T4.4a | Search service composition | D | Main session | T4.2b, T4.3, T4.1c | ✅ | W12 d556001, [reviewed and verified](../docs/gates/G3.md#peer-review-follow-up) |
| T4.4b | HTTP route, deadline, rate limit | D | Main session | T4.4a, T2.3 | ✅ | W13 5774149, [reviewed and verified](../docs/gates/G3.md#peer-review-follow-up) |
| G3f | G3 final: opening-line spellings reach the candidate set | — | Advisor | T4.2b, Q.1 | ⬜ | |
| T4.5 | Run D and decision-gate report | C | Main session | T0.5, T4.4b, Q.6, G3f | 🟨 | Code and tests done. The dev report waits for H0, Q.6 and G3 final ([G4](../docs/gates/G4.md)). |
| T5.1 | Search UI, song context, feedback | D | Main session | T4.4b | ✅ | W14, Astra high review findings fixed and verified |
| T5.2 | Alias review admin (owns `lib/db/aliases.ts`, a Lane B exception) | D | Main session | T4.4b | ✅ | W14, Astra high review findings fixed and verified |
| T5.3 | Neon walkthrough and latency regimes | B | Main session | T4.4b, H1 | ⬜ | Local rehearsal passed. Live locale gate and latency report pending H1. |
| T5.4 | Benchmark report generator | C | Main session | T4.5 | 🟨 | Code and tests done. The dev report waits for the same inputs as T4.5. |
| Q.1 | Recruit readers, collect spellings | — | Project owner | H0 | ⬜ | |
| Q.2 | Label tooling: validation and CSV import | C | Opus 5.5 | T0.4, T0.3 | ✅ | GPT 6.3 Astra (owner), review fixes by orchestrator |
| Q.3 | Label tooling: double review and κ | C | Opus 5.5 | Q.2 | ✅ | review APPROVE, minors fixed by orchestrator |
| Q.4 | Label tooling: song-family split and freeze check | C | Opus 5.5 | Q.3 | ✅ | W7; Gemini APPROVE, Astra CHANGES (fixed seed 42 by orchestrator); labels-frozen CI |
| Q.5 | Label data: import and double review | — | Project owner + orchestrator | Q.1, Q.3, T0.3 | ⬜ | |
| Q.6 | Label data: split and test freeze (step 1, before T4.5); alias freeze (steps 2–3, after T5.2, before any `--final` run) | — | Orchestrator, with owner approval | Q.5, Q.4 | ⬜ | |
| T6.1 | pgrx extension functions | E | Main session | G4 = GO | ✅ | Built ahead of G4 at the owner's request and merged by the owner in PR #1, 2352d62 ([notes](changes.md)). G4 is still open. |
| T6.2 | PostgreSQL 16/17/18 matrix | E | Main session | T6.1 | ✅ | PR #1. Green on all three locally and in CI ([run](https://github.com/gokul1108/pg_tamil/actions/runs/51258207687)). |
| T6.3 | pgrx/WASM parity and Run E | E | Main session | T6.2 | ✅ | PR #1. Parity and Run E are identical. G6 is not signed yet ([G6](../docs/gates/G6.md)). |
| T8.1 | Upgrade and rollback scripts | E | Main session | T6.3 | ✅ | PR #1. Green on all three majors ([operations](../docs/operations.md)). |
| T8.2 | Packaging and Docker example | O | Main session | T8.1, T5.1 | ✅ | PR #1. `docker/example`. |
| T8.3 | Guides in English and Tamil | O | Main session | T5.3, T6.1 | 🟨 | Written. A Tamil reader from Q.1 still has to review the Tamil guide. |
| T8.4 | Security and licence audit | O | Main session + advisor | T8.2, T8.3 | 🟨 | [Audit](../docs/licences.md) done for code. Text rights wait for H0. |

T3.5 is listed before T3.4 on purpose. T3.4 consumes `TermStats`, which T3.5 owns.

Phase 7 (linguistic research) is off the critical path. It gets its own plan after G5.

```mermaid
flowchart LR
    S0 --> A1{A1} --> T01[T0.1]
    T01 --> T02[T0.2] --> T03[T0.3]
    T01 --> T04[T0.4]
    T03 & T04 & H0 --> T05[T0.5]
    T01 --> T11[T1.1] --> T12[T1.2] --> T13[T1.3] --> T15[T1.5]
    T01 --> T14[T1.4 test] --> T15
    T13 --> T21[T2.1] --> T22[T2.2]
    T15 --> T22
    T21 --> T23[T2.3]
    T13 --> T31[T3.1] & T32[T3.2]
    T01 --> T33[T3.3]
    T01 --> T30[T3.0 test]
    T31 & T32 & T33 & T30 --> T35[T3.5] --> T34[T3.4] --> T36[T3.6] --> T37[T3.7]
    T22 --> T37
    T01 --> T40[T4.0 test]
    T37 & T03 --> T41a[T4.1a] --> T41b[T4.1b] --> T41c[T4.1c]
    T02 & T03 --> T42a[T4.2a] --> T42b[T4.2b]
    T41a & T37 --> T42b
    T36 & T37 & T40 --> T43[T4.3]
    T42b & T43 & T41c --> T44a[T4.4a] --> T44b[T4.4b]
    T23 --> T44b
    T04 & T03 --> Q2[Q.2] --> Q3[Q.3] --> Q4[Q.4]
    H0 --> Q1[Q.1] --> Q5[Q.5]
    Q3 & T03 --> Q5 --> Q6[Q.6]
    Q4 --> Q6
    T37 --> G3p{G3 provisional}
    T42b & Q1 --> G3f{G3 final}
    T05 & T44b & Q6 & G3f --> T45[T4.5] --> G4{G4} --> T61[T6.1]
    T44b --> T51[T5.1] & T52[T5.2] & T53[T5.3]
    H1 --> T53
    T45 --> T54[T5.4]
```

---

## Phase 0 · Foundation and baseline

### Task S0 and gate A1 (orchestrator and advisor)

- [ ] `git init` in `pg-tamil/`. Add `.gitignore` (`target/`, `node_modules/`, `.env*`, `.next/`, `/tmp`), the plan and `specs/`. With the project owner's approval, commit `chore: import plan and specs`. The owner's standing rule is that commits happen only on request.
- [ ] Submit A1 to the advisor at `xhigh` (orchestration.md §5). Dispatch nothing until the verdict is **GO**.

### Task T0.1: Repository scaffold, CI, Docker (orchestrator)

**Files:**
- Create the following:

  | Area | Files |
  |---|---|
  | Rust workspace | `Cargo.toml` (members `crates/tamil-core`, `crates/tamil-search`, `crates/parity-gen`, `bindings/wasm`), `rust-toolchain.toml` |
  | `tamil-core` | `crates/tamil-core/{Cargo.toml,src/lib.rs,src/version.rs,src/error.rs,src/script.rs}` |
  | `tamil-search` | `crates/tamil-search/{Cargo.toml,src/lib.rs}` |
  | Parity generator | `crates/parity-gen/{Cargo.toml,src/main.rs}` (stub) |
  | WASM | `bindings/wasm/{Cargo.toml,src/lib.rs,package.json}` (stub crate that builds) |
  | Fuzzing | `crates/tamil-core/fuzz/{Cargo.toml,fuzz_targets/analyze.rs}` (stub) |
  | Node workspace | `package.json`, `pnpm-workspace.yaml` |
  | Workspace packages | `sql/package.json`, `examples/thiruppugazh/lib/package.json`, `examples/thiruppugazh/app/package.json` (Next.js plus Playwright config), `examples/thiruppugazh/importer/package.json`, `benchmarks/thiruppugazh/{harness,baselines}/package.json`, `benchmarks/thiruppugazh/labels/tools/package.json` |
  | Docker | `docker/compose.yml`, `docker/pgbouncer/pgbouncer.ini` |
  | CI | `.github/workflows/ci.yml` |
  | Docs | `README.md`, `LICENSE` (Apache-2.0) |
- Test: `crates/tamil-core/tests/version.rs`

**Interfaces:**
- **Rust types.**
  - `tamil_core::RulesVersion`: a newtype over `u32` with `TryFrom<u32>` and `const V1`.
  - `tamil_core::AnalysisError`: C12, all five variants.
  - `tamil_core::Script`: C4, with serde `snake_case`.
- **Docker services.**
  - `postgres`: image `postgres:17`, host port `54317`. User, password and database are all `pgtamil`, a local throwaway credential.
  - `pgbouncer`: transaction mode, `max_prepared_statements = 0`, host port `64317`, pointing at `postgres`.
- **Package names.** Every package used by `pnpm --filter <name>` exists, with a `test` script that passes on an empty suite. The names are `@pg-tamil/sql`, `@pg-tamil/lib`, `@pg-tamil/app`, `@pg-tamil/importer`, `@pg-tamil/harness`, `@pg-tamil/baselines`, `@pg-tamil/label-tools` and `@pg-tamil/wasm`.

- [ ] **Step 1: Write the failing test:**

```rust
#[test] fn rules_version_one_exists() { assert_eq!(u32::from(RulesVersion::try_from(1).unwrap()), 1); }
#[test] fn rules_version_two_is_unknown() {
    assert_eq!(RulesVersion::try_from(2), Err(AnalysisError::UnknownRulesVersion { version: 2 }));
}
#[test] fn script_serializes_snake_case() { assert_eq!(serde_json::to_string(&Script::TamilDigit).unwrap(), "\"tamil_digit\""); }
```

- [ ] **Step 2: Run** `cargo test -p tamil-core`. Expected: FAIL.
- [ ] **Step 3: Implement** the three types.
- [ ] **Step 4: Write CI** with these jobs:

  | Job | Steps |
  |---|---|
  | `rust` | fmt check, `clippy --workspace -- -D warnings`, `test --workspace` |
  | `node` | Start `docker/compose.yml` with `docker compose up -d --wait` (PostgreSQL 17 on 54317, and PgBouncer in transaction mode on 64317), then `pg_isready` against both ports. Run `pnpm install --frozen-lockfile`, then `wasm-pack build bindings/wasm --target nodejs --release`, then `pnpm -r --filter "!@pg-tamil/sql" test`. Unit `test` scripts never run parity (T2.2) |
  | `sql` | PostgreSQL 16, 17 and 18 as a matrix; `pnpm install --frozen-lockfile`, then `pnpm --filter @pg-tamil/sql test` |
  | `wasm` | `wasm-pack build bindings/wasm --target nodejs --release` |
  | `e2e` | Playwright install and the app test, which passes as empty |
- [ ] **Step 5: Verify:**
  - `cargo fmt --check && cargo clippy --workspace -- -D warnings && cargo test --workspace` passes.
  - `pnpm -r test` passes.
  - `docker compose -f docker/compose.yml up -d && psql "postgres://pgtamil:pgtamil@localhost:64317/pgtamil" -c 'select 1'` prints `1`.
- [ ] **Step 6: Commit** `chore: scaffold workspace, CI and local database`.

### Task T0.2: Schema migrations, roles, locale gate

**Files:**
- Create:
  - `sql/migrations/0001_init.sql`: the plan §4 DDL, verbatim.
  - `sql/migrations/0002_stats_feedback.sql` and `sql/migrations/0003_roles.sql`: both from C14.
  - `sql/checks/locale_gate.sql`, `scripts/db.ts`, `scripts/locale-gate.ts`.
- Test: `sql/tests/schema.test.ts`, `sql/tests/roles.test.ts`, `sql/tests/locale-gate.test.ts`

**Interfaces:**
- **`migrate(client: pg.ClientBase): Promise<string[]>`.**
  - It is idempotent and records applied files in `schema_migrations(name text primary key, applied_at timestamptz)`.
  - It runs over a direct connection, as the database owner.
- **`testDatabase(): Promise<{ url: string; drop(): Promise<void> }>`.** It creates a throwaway database for each test file.
- **`localeGate(client)`.** It returns a promise of `{ datcollate, datctype, datlocprovider, ascii_trgm: string[], tamil_trgm: string[], pass: boolean }`.
- **`pnpm locale-gate`.** It reads `DATABASE_URL` from the environment, never from argv. It prints the JSON and exits 1 when `pass` is false.

- [ ] **Step 1: Write the failing tests:**

```ts
test('migrations apply twice without error', async () => { expect(await migrate(c)).toHaveLength(3); expect(await migrate(c)).toHaveLength(0); });
test('line_no must be positive', ...rejects /song_lines_line_no_check/);
test('only one active rules version per profile', ...second active insert rejects /rules_one_active/);
test('invalid line_kind rejected', ...);
test('alias span must be non-empty', ...span_end_byte = span_start_byte rejects);
test('term over 512 bytes rejected', ...);
test('roles are NOLOGIN and have no admin memberships', ...pg_roles.rolcanlogin = false; pg_auth_members empty for both);
test('reader cannot select search_feedback', ...SET ROLE tamil_reader inside the test session; SELECT rejects 42501; INSERT succeeds);
test('reader cannot write songs', ...);
test('locale gate ascii trigrams are locale independent', async () => {
  const g = await localeGate(c);
  expect(g.ascii_trgm).toEqual(['  m','  t',' mu',' ta','ait','aru','it ','mut','ru ','tai','tar','tta','utt']);
  expect(g.pass).toBe(true);
});
```

  Tests may use `SET ROLE` inside their own test session. The application-SQL rule does not cover test fixtures.
- [ ] **Step 2: Run** `pnpm --filter @pg-tamil/sql test`. Expected: FAIL.
- [ ] **Step 3: Implement** the migrations, the runner and the gate.
- [ ] **Step 4: Run** the tests on PostgreSQL 17. Expected: PASS. CI runs 16 and 18 after the merge.
- [ ] **Step 5: Commit** `feat(sql): schema, stats, roles and locale gate`.

### Task T0.3: Edition importer and sample edition

**Files:**
- Create: `examples/thiruppugazh/importer/src/{manifest.ts,import.ts,cli.ts}`, `fixtures/editions/sample/manifest.json`, `fixtures/editions/sample/songs/*.json`
- Modify: `examples/thiruppugazh/importer/package.json` (from T0.1). Add the export `"./source": "./src/import.ts"`, so that `@pg-tamil/importer/source` gives `importEdition` and `parseManifest` without loading anything else.
- Test: `examples/thiruppugazh/importer/test/import.test.ts`

**Interfaces:**
- **Consumes:** `migrate` and `testDatabase` (T0.2).
- **`parseManifest(dir: string): Promise<EditionManifest>`.** Validated with zod against C16.
- **`importEdition(client: pg.PoolClient, dir: string): Promise<ImportReport>`.**
  - `ImportReport = { editionId: number; songs: number; lines: number; status: 'imported' | 'unchanged' }`.
  - It writes source rows only, opens and commits its own transaction, and never imports `@pg-tamil/wasm`. T0.5, T4.2a and the `sql` CI job import it from `@pg-tamil/importer/source` and depend on this. It stays true after T4.1a. T4.1a adds the derived keys through a separate function, `importEditionWithKeys`.
- **Errors.** Each is thrown as `ImportError` with a `code`: `EditionChecksumMismatch`, `LineNumberGap`, `DuplicateSongNumber` or `InvalidLineKind`.
- **The sample edition.** Every later integration test uses it.
  - It has 5 songs and 11 lines, and `"licence_terms": "test fixture; synthetic lines marked"`.
  - `பெருமாளே` occurs in 5 of 5 songs, so it is ubiquitous.
  - Every other Tamil term occurs in exactly 1 of 5 songs, which is 20%. That is exactly the C1 boundary, and these terms are *not* ubiquitous.

  The exact content:

  | song_number | line_no | kind | text | synthetic |
  |---|---|---|---|---|
  | 6 | 1 | lyric | `முத்தைத்தரு பத்தித் திருநகை` | no |
  | 6 | 2 | lyric | `அத்திக்கிறை சத்திச் சரவண` | no |
  | 6 | 3 | lyric | `பெருமாளே` | yes |
  | S2 | 1 | lyric | `பள்ளி அறையில் படித்தான்` | yes |
  | S2 | 2 | lyric | `பெருமாளே` | yes |
  | S3 | 1 | lyric | `பல்லி சுவரில் ஓடியது` | yes |
  | S3 | 2 | lyric | `பெருமாளே` | yes |
  | S4 | 1 | heading | `திருப்புகழ் மாதிரி` | yes |
  | S4 | 2 | lyric | `முருகன் temple வழிபாடு` | yes |
  | S4 | 3 | lyric | `பெருமாளே` | yes |
  | S5 | 1 | lyric | `பெருமாளே` | yes |

  `fixtures/editions/sample-other/` holds a second edition with code `other-edition`. Its one song, `6`, has line 1 `முத்தைத்தரு பத்தித் திருநகை`. It is used for edition-leakage tests.

- [ ] **Step 1: Write the failing tests:**
  - `imports sample edition with counts 5 songs / 11 lines`.
  - `second import of same revision is unchanged`.
  - `same code+revision with different bytes throws EditionChecksumMismatch`.
  - `line_no gap throws LineNumberGap`, using a temporary copy with line 2 removed.
  - `failure mid-import leaves no rows`: inject an invalid kind into song S3, then assert that `songs` has 0 rows.
- [ ] **Step 2: Run** `pnpm --filter @pg-tamil/importer test`. Expected: FAIL.
- [ ] **Step 3: Implement.** Do the whole import in one transaction. `manifest_sha256` and `raw_import_text` follow C16.
- [ ] **Step 4: Run** the tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(importer): edition importer with sample editions`.

### Task T0.4: Evaluation harness and statistics

**Files:**
- Create: `benchmarks/thiruppugazh/harness/src/{labels.ts,run.ts,metrics.ts,stats.ts,report.ts}`
- Test: `benchmarks/thiruppugazh/harness/test/{metrics,stats,labels}.test.ts`

**Interfaces:**
- **`loadLabels(path): Promise<Label[]>`.** Validated with zod against C17.
- **The `SearchSystem` interface:**

  ```ts
  interface SearchSystem {
    name: string;
    search(query: string): Promise<SystemResult>;
  }
  type SystemResult = {
    status: 'ok' | 'no_confident_match';
    candidates: { song_number: string; line_no: number }[];      // before ranking; for candidate recall
    lines: { song_number: string; line_no: number; score: number }[];
    songs: { song_number: string; supporting_lines: number[]; score: number }[];
  };
  ```
- **`runSystem(sys, labels): Promise<RunResult>`.**
- **Metrics:** `hitAt(run, k)`, `mrr(run)`, `songHitAt(run, 5)`, `candidateRecall(run)`, `negativeFalseConfidentRate(run)`, `ambiguousRecallAt5(run)` and `byCategory(run)`.
- **Statistics:** `wilson(successes, n): [number, number]`, `clusteredBootstrap(values, clusters, { iters: 10000, seed: 42 })`, `pairedBootstrapDiff(a, b, clusters, opts)` and `mcnemarExact(b, c): number`. They use the seeded PRNG mulberry32.
- **`writeReport(runs, path)`.** It writes Markdown with per-category tables and confidence intervals.
- **Rule.** A negative query counts as false-confident when `status === 'ok'`, whether the confident answer is a line, a song, or both.
- **Held-out guard.** `loadLabels` refuses any file whose labels have `split: "test"`, or whose basename is `test.jsonl`, unless two conditions hold:
  - `PG_TAMIL_FINAL_AUTH` is set;
  - its value matches a `final-run authorization: <id>` line in `specs/changes.md`.

  Every CLI that reads labels goes through `loadLabels`, so T0.5, T4.5 and T5.4 all inherit the guard.

- [ ] **Step 1: Write the failing tests:**

```ts
test('wilson 85/100', () => { const [lo, hi] = wilson(85, 100); expect(lo).toBeCloseTo(0.767, 3); expect(hi).toBeCloseTo(0.907, 3); });
test('mcnemar exact b=10 c=2', () => expect(mcnemarExact(10, 2)).toBeCloseTo(0.0386, 4));
test('bootstrap is deterministic for a seed', () => expect(clusteredBootstrap(v, cl, o)).toEqual(clusteredBootstrap(v, cl, o)));
test('hit@1, hit@5, mrr on 6 hand-built labels', ...expect values 0.5, 0.8333, 0.6389);
test('negative label with status ok and a line counts as false-confident', ...);
test('negative label with no_confident_match is not false-confident', ...);
test('candidate recall counts accept lines present in candidates', ...);
test('label with unit other than utf16 is rejected', ...);
test('negative label answered by a song only counts as false-confident', ...);
test('loadLabels refuses test split without recorded authorization', ...);
```

  The hand-built set has 6 positive labels. Their correct answers sit at ranks 1, 1, 1, 2, 3 and absent. That gives:
  - Hit@1 = 3/6 = 0.5;
  - Hit@5 = 5/6 = 0.8333;
  - MRR = (1 + 1 + 1 + 0.5 + 0.3333 + 0) / 6 = 0.6389.
- [ ] **Step 2: Run** `pnpm --filter @pg-tamil/harness test`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(harness): labels, metrics and statistics`.

### Task T0.5: Comparison Runs A–C

**Files:**
- Create: `benchmarks/thiruppugazh/baselines/src/{runA.ts,runB.ts,runC.ts,naiveTranslit.ts,cli.ts}`, `benchmarks/thiruppugazh/baselines/sql/baseline_c.sql`
- Test: `benchmarks/thiruppugazh/baselines/test/baselines.test.ts`

**Interfaces:**
- **Consumes:** `importEdition` from `@pg-tamil/importer/source` (T0.3), plus `SearchSystem` and `writeReport` (T0.4).
- **Run A.** Plain SQL `strpos(normalize(original_text, NFC), normalize($1, NFC))`, plus a compact form with the spaces removed.
- **Run B.**
  - Query: `to_tsvector('simple', original_text) @@ plainto_tsquery('simple', $1)`, ordered by `ts_rank`. PostgreSQL has no Tamil text-search configuration, and the report says so.
  - The report records `localeGate` output and `ts_debug('simple', $1)` for each missed query.
- **Run C.**
  - A naive per-letter transliteration is stored in table `baseline_c(line_id, roman)`, with a `gist_trgm_ops` index, and ranked by `$1 <<-> roman`.
  - It is implemented independently and must not import the core.
- **Two lines (CR-19).** Each run also searches every pair of neighbouring lyric lines, joined with a space, in the same way. A pair answers only for its song, with both lines as support, and only when it scores higher than every single line of that song. Line results and candidates do not change.
- **CLI:** `pnpm bench:baselines --edition <dir> --labels <file> --out <md>`.

- [ ] **Step 1: Write the failing tests** against the sample edition:
  - `runA finds பத்தித் திருநகை at rank 1`.
  - `runA finds a decomposed-vowel query`: the query is `'கொ'.normalize('NFD') + 'டு'` against a temporary line `கொடு`.
  - `runB report includes locale gate block`.
  - `runC returns at least one candidate for muthai tharu pathi`.
- [ ] **Step 2: Run** `pnpm --filter @pg-tamil/baselines test`. Expected: FAIL.
- [ ] **Step 3: Implement** the three runs.
- [ ] **Step 4: Run** the tests. Expected: PASS.
- [ ] **Step 5: Run the CLI.** This step needs **H0**: the 20 licensed songs and the 50 pilot labels. Commit the report as `benchmarks/thiruppugazh/reports/G0-baselines.md`.
- [ ] **Step 6: Commit** `feat(bench): comparison runs A-C`.

**Gate G0 evidence:**

- the report;
- its list of missed pilot queries, each with its expected line;
- a rebuild from an empty database (`docker compose down -v`, then migrate, import and run) that reproduces the same misses by natural key.

---

## Phase 1 · Text core (Lane A)

### Task T1.1: Search normalization and offset map

**Files:**
- Create: `crates/tamil-core/src/normalize.rs`, `crates/tamil-core/src/offset_map.rs`
- Modify: `crates/tamil-core/src/lib.rs`
- Test: `crates/tamil-core/tests/normalize.rs`

**Interfaces:**
- `pub fn normalize(input: &str, v: RulesVersion) -> Normalized`.
- `pub struct Normalized { pub text: String, pub map: OffsetMap }`.
- `impl OffsetMap { pub fn to_original(&self, p: usize) -> usize; pub fn to_original_range(&self, r: Range<usize>) -> Range<usize> }`.
- `pub const UNICODE_VERSION: &str`.
- Behaviour: exactly C2, including provenance.

- [ ] **Step 1: Write the failing tests:**

```rust
#[test] fn nfc_composes_o_sign() { let n = normalize("\u{0B95}\u{0BC6}\u{0BBE}", V1); assert_eq!(n.text, "\u{0B95}\u{0BCA}"); assert_eq!(n.map.to_original(n.text.len()), 9); }
#[test] fn joiner_inside_split_vowel_recomposes() { let s = "\u{0B95}\u{0BC6}\u{200D}\u{0BBE}"; let n = normalize(s, V1); assert_eq!(n.text, "கொ"); assert_eq!(n.map.to_original_range(0..n.text.len()), 0..12); }
#[test] fn removes_zwj_and_keeps_map_endpoints() { let s = "த\u{200D}மிழ்"; let n = normalize(s, V1); assert_eq!(n.text, "தமிழ்"); assert_eq!(n.map.to_original(n.text.len()), s.len()); }
#[test] fn nbsp_and_runs_collapse() { assert_eq!(normalize(" முருகா\u{00A0}\u{00A0}வா ", V1).text, "முருகா வா"); }
#[test] fn folds_sha_to_sa() { assert_eq!(normalize("ஶ்ரீ", V1).text, "ஸ்ரீ"); }
#[test] fn folds_e_la_to_au_only_for_bare_la() {
    assert_eq!(normalize("கெள", V1).text, "கௌ");
    assert_eq!(normalize("கெள்", V1).text, "கெள்");
    assert_eq!(normalize("கெளி", V1).text, "கெளி");
    assert_eq!(normalize("ஒள", V1).text, "ஔ");
    assert_eq!(normalize("ஒளி", V1).text, "ஒளி");
}
#[test] fn reorders_aa_e_to_o() { assert_eq!(normalize("க\u{0BBE}\u{0BC6}", V1).text, "கொ"); }
#[test] fn bare_la_requires_no_following_sign() { assert_eq!(normalize("கெளெள", V1).text, "கெளௌ"); }
#[test] fn ellipsis_run_becomes_space_single_kept() { assert_eq!(normalize("முருகா......வா", V1).text, "முருகா வா"); assert_eq!(normalize("முருகா…வா", V1).text, "முருகா…வா"); }
#[test] fn dash_between_tamil_letters_only() { assert_eq!(normalize("முருகா-வா", V1).text, "முருகா வா"); assert_eq!(normalize("a-b", V1).text, "a-b"); }
#[test] fn all_invisible_is_empty() { let n = normalize("\u{200B}\u{200D}", V1); assert_eq!(n.text, ""); assert_eq!(n.map.to_original(0), 0); }
#[test] fn whitespace_only_is_empty() { assert_eq!(normalize(" \u{00A0}\t", V1).text, ""); }
#[test] fn reordered_marks_share_provenance() {
    let n = normalize("x\u{315}\u{300}", V1);
    assert_eq!(n.text, "x\u{300}\u{315}");
    assert_eq!(n.map.to_original_range(1..n.text.len()), 0..5);
    assert_eq!(n.map.to_original(1), 0);
    assert_eq!(n.map.to_original(n.text.len()), 5);
}
proptest! { #[test] fn map_is_monotone_and_on_char_boundaries(s in tamil_mixed_string()) { /* C2 map properties */ } }
```

  `tamil_mixed_string()` generates strings of length 0–64 from U+0B80–U+0BFF, ASCII, U+200B–U+200D, U+00A0, U+2026 and `-`.

  In `bare_la_requires_no_following_sign`, the first `ள` carries `ெ`, so it is not bare and `கெள` stays. The final `ளெள` folds to `ளௌ`.
- [ ] **Step 2: Run** `cargo test -p tamil-core --test normalize`. Expected: FAIL.
- [ ] **Step 3: Implement.** Pin `unicode-normalization` exactly (`=x.y.z`) in a `build(root)` commit.
- [ ] **Step 4: Run** the tests. Expected: PASS, with proptest at its default 256 cases.
- [ ] **Step 5: Commit** `feat(core): search normalization with provenance map`.

### Task T1.2: Tamil letters state machine

**Files:**
- Create: `crates/tamil-core/src/letters.rs`
- Test: `crates/tamil-core/tests/letters.rs`

**Interfaces:**
- `pub fn letters(text: &str) -> (Vec<Unit>, Vec<Diagnostic>)`, with:
  - `pub struct Unit { pub range: Range<usize>, pub kind: UnitKind, pub script: Script }`;
  - `pub enum UnitKind { Letter, Other }`;
  - `pub enum Diagnostic { StrayMark { byte_offset: usize } }`.
- `pub fn tamil_letters(text: &str) -> Vec<&str>` returns the letter slices.
- `pub fn tamil_letters_only(s: &str) -> String` follows C3.
- The input is already normalized, and the function does not normalize it again. Behaviour follows C3.

- [ ] **Step 1: Write the failing tests:**

```rust
#[test] fn tamil_is_three_letters() { assert_eq!(tamil_letters("தமிழ்"), ["த", "மி", "ழ்"]); }
#[test] fn ksha_is_one_letter() { assert_eq!(tamil_letters("க்ஷேத்ரம்"), ["க்ஷே", "த்", "ர", "ம்"]); }
#[test] fn ksha_takes_at_most_one_sign() { let (u, d) = letters("க்ஷேே"); assert_eq!(u.len(), 2); assert_eq!(d, [Diagnostic::StrayMark { byte_offset: 12 }]); }
#[test] fn sri_is_one_letter() { assert_eq!(tamil_letters("ஸ்ரீமுருகா"), ["ஸ்ரீ", "மு", "ரு", "கா"]); }
#[test] fn sri_followed_by_sign_is_stray() { let (_, d) = letters("ஸ்ரீி"); assert_eq!(d, [Diagnostic::StrayMark { byte_offset: 12 }]); }
#[test] fn aytham_is_a_letter() { assert_eq!(tamil_letters("அஃது"), ["அ", "ஃ", "து"]); }
#[test] fn stray_sign_reports_diagnostic() { let (u, d) = letters("\u{0BBF}க"); assert_eq!(d, [Diagnostic::StrayMark { byte_offset: 0 }]); assert_eq!(u.len(), 2); }
#[test] fn standalone_au_length_mark_is_stray() { let (_, d) = letters("\u{0BD7}"); assert_eq!(d.len(), 1); }
#[test] fn om_is_other() { let (u, _) = letters("ௐ"); assert_eq!(u[0].kind, UnitKind::Other); assert_eq!(u[0].script, Script::Other); }
#[test] fn tamil_digit_is_other_unit() { let (u, _) = letters("௧"); assert_eq!(u[0].script, Script::TamilDigit); }
#[test] fn letters_only_concatenates() { assert_eq!(tamil_letters_only("முருகன் temple 12"), "முருகன்"); }
```

- [ ] **Step 2: Run** `cargo test -p tamil-core --test letters`. Expected: FAIL.
- [ ] **Step 3: Implement** a hand-written state machine over `char_indices`, using the C3 inventory tables. Do not use a grapheme crate.
- [ ] **Step 4: Run** the tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(core): Tamil letter segmentation`.

### Task T1.3: Tokens and span conversion

**Files:**
- Create: `crates/tamil-core/src/tokenize.rs`, `crates/tamil-core/src/span.rs`
- Test: `crates/tamil-core/tests/tokenize.rs`, `crates/tamil-core/tests/span.rs`

**Interfaces:**
- `pub fn tokenize(input: &str, v: RulesVersion) -> Vec<Token>` follows C4. It normalizes internally, and its spans point into `input`.
- `pub fn tokenize_normalized(n: &Normalized) -> Vec<(Token, Range<usize>)>` returns each token together with its range in the normalized text.
- `pub mod span { pub fn bytes_to_utf16(text: &str, byte: usize) -> usize; pub fn bytes_to_scalar1(text: &str, byte: usize) -> usize; pub fn utf16_to_bytes(text: &str, unit: usize) -> Option<usize>; }`.

- [ ] **Step 1: Write the failing tests:**

```rust
#[test] fn mixed_query_tokens() {
    let t = tokenize("முருகன் temple 12", V1);
    assert_eq!(t.iter().map(|x| (x.script, x.start, x.end)).collect::<Vec<_>>(),
               [(Script::Tamil, 0, 21), (Script::Latin, 22, 28), (Script::Digit, 29, 31)]);
}
#[test] fn spans_survive_nfc_shrink() { let s = "\u{0B95}\u{0BC6}\u{0BBE}"; assert_eq!(tokenize(s, V1)[0].end, 9); }
#[test] fn zwj_inside_word_is_one_token() { assert_eq!(tokenize("த\u{200D}மிழ்", V1).len(), 1); }
#[test] fn latin1_letters_are_latin() { assert_eq!(tokenize("café", V1)[0].script, Script::Latin); }
#[test] fn multiplication_sign_is_punct() { assert_eq!(tokenize("a×b", V1).len(), 2); }
#[test] fn tamil_digits_token() { assert_eq!(tokenize("௧௨", V1)[0].script, Script::TamilDigit); }
#[test] fn utf16_golden() { let l = "முத்தைத்தரு பத்தித் திருநகை"; assert_eq!(span::bytes_to_utf16(l, 55), 19); assert_eq!(span::bytes_to_utf16(l, 33), 11); }
#[test] fn supplementary_plane_counts_two_utf16() { let s = "\u{11FC0}த"; assert_eq!(span::bytes_to_utf16(s, 4), 2); }
#[test] fn utf16_to_bytes_golden() { let l = "முத்தைத்தரு பத்தித் திருநகை"; assert_eq!(span::utf16_to_bytes(l, 19), Some(55)); assert_eq!(span::utf16_to_bytes(l, 999), None); }
#[test] fn utf16_inside_surrogate_pair_is_none() { let s = "\u{11FC0}த"; assert_eq!(span::utf16_to_bytes(s, 2), Some(4)); assert_eq!(span::utf16_to_bytes(s, 1), None); }
#[test] fn scalar1_is_one_based() { assert_eq!(span::bytes_to_scalar1("தமிழ்", 0), 1); assert_eq!(span::bytes_to_scalar1("தமிழ்", 6), 3); }
```

- [ ] **Step 2: Run** `cargo test -p tamil-core --test tokenize --test span`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(core): tokens with original spans and unit conversion`.

### Task T1.4: Independent Unicode fixtures (Gemini 4 Neon, test author)

**Files:**
- Create: `fixtures/unicode/normalize.jsonl` (at least 60 cases), `fixtures/unicode/letters.jsonl` (at least 40), `fixtures/unicode/tokens.jsonl` (at least 30), `fixtures/README.md`

**Interfaces:**
- **Consumes:** `contracts.md` C2, C3, C4 and C17, and nothing else. Use brief 7.3.
- **Produces:** fixture files in the C17 format. Every case has `id`, `rule` and `source: "hand"`.

- [ ] **Step 1: Write the cases.** Cover:
  - every C2 step and fold row, including the bare-ள condition and the single-pass rule;
  - every C3 letter kind and both conjuncts, with their limits;
  - every C4 script class.

  Add these edge cases:
  - empty input, all-invisible input, and whitespace-only input;
  - a rule firing at the start and at the end of a string;
  - consecutive triggers;
  - stray marks, including U+0BD7;
  - a decomposed vowel sign split by ZWJ.
- [ ] **Step 2: Validate** every file. Each must parse and have the required fields: `python3 -I -c "import json,sys;[json.loads(l) for f in sys.argv[1:] for l in open(f)]" fixtures/unicode/*.jsonl`. Expected: no output, exit 0.
- [ ] **Step 3: Commit** `test(fixtures): independent Unicode fixtures`.

### Task T1.5: Fixture runner, property tests, fuzz

**Files:**
- Create: `crates/tamil-core/tests/unicode_fixtures.rs`, `crates/tamil-core/tests/no_panic.rs`
- Modify: `crates/tamil-core/fuzz/fuzz_targets/analyze.rs`

- [ ] **Step 1: Write `unicode_fixtures.rs`.** It loads every file under `fixtures/unicode/` and checks `normalize` (text and ranges), `letters` (letters and diagnostics) and `tokenize` against each case. On failure it prints the case's `id` and `rule`.
- [ ] **Step 2: Write `no_panic.rs`.** It is a proptest with 10,000 cases over arbitrary `String`s. It calls all public functions and asserts that every token span lies inside the input and falls on char boundaries.
- [ ] **Step 3: Run** `cargo test -p tamil-core` and fix the core until it passes. If a fixture contradicts `contracts.md`, report `BLOCKED` with the case `id`. Do not edit fixtures.
- [ ] **Step 4: Run the fuzzer:** `cargo +nightly fuzz run analyze -- -max_total_time=600`. Expected: no crash. Put the run summary in the report.
- [ ] **Step 5: Commit** `test(core): fixture runner, property tests and fuzz target`.

**Gate G1 evidence:**

- `cargo test -p tamil-core` output;
- the fuzz summary;
- a whole-lane review of `crates/tamil-core` by a fresh Gemini 4 Neon reviewer run.

---

## Phase 2 · WASM adapter and parity (Lane D)

### Task T2.1: WASM binding, analysis exports

**Files:**
- Modify: `bindings/wasm/src/lib.rs`, `bindings/wasm/package.json` (`pretest` script)
- Create: `bindings/wasm/ts/index.ts`
- Test: `bindings/wasm/test/analysis.test.ts`

**Interfaces:**
- The npm package `@pg-tamil/wasm`, built with `wasm-pack build --target nodejs --release`. Its `pretest` script runs that build, so `pnpm --filter @pg-tamil/wasm test` never tests a stale `.wasm`.
- Its TypeScript API:

```ts
type Result<T> = { ok: true; value: T } | { ok: false; error: { code: string; [k: string]: unknown } };
type JsonSpan = { start: number; end: number; unit: 'utf16' };
export const RULES_VERSION: number;
export const BUNDLE_SHA256: string;   // "" until T3.4 adds the bundle
export function normalize(text: string, version: number): Result<string>;
export function letters(text: string): Result<string[]>;
export function tokenize(text: string, version: number): Result<{ text: string; script: string; span: JsonSpan }[]>;
```

- [ ] **Step 1: Write the failing tests:**
  - `tokenize returns utf16 spans for the golden line`: the first token is `{start: 0, end: 11, unit: 'utf16'}`.
  - `version 2 returns error envelope UnknownRulesVersion`.
  - `lone surrogate input does not throw`.
  - `RULES_VERSION is 1`.
- [ ] **Step 2: Run** `pnpm --filter @pg-tamil/wasm test`. Expected: FAIL.
- [ ] **Step 3: Implement** with `serde-wasm-bindgen`. Exports never throw.
- [ ] **Step 4: Run** the tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(wasm): analysis exports`.

### Task T2.2: Native/WASM parity harness (Unicode functions only)

**Files:**
- Modify: `crates/parity-gen/src/main.rs`, `bindings/wasm/package.json` (test scripts)
- Create: `bindings/wasm/test/parity.test.ts`, `bindings/wasm/scripts/parity.sh`
- The orchestrator adds the CI `parity` job, which runs `bindings/wasm/scripts/parity.sh`.

**Interfaces:**
- `cargo run -p parity-gen -- fixtures target/parity/native` takes the **fixtures root**. It processes every subdirectory it has a handler for and prints the names of the ones it skips. In T2.2 the only handler is `unicode` (`normalize`, `letters`, `tokenize`). T3.7 adds `keys` and `queries`, and T4.3 adds `ranking`, by editing only `crates/parity-gen/src/main.rs` and `parity.test.ts`. It writes canonical JSONL (C17).
- `parity.test.ts` writes `target/parity/wasm` for the same set of subdirectories and compares the two byte for byte. A directory that only one side produced is a failure.
- **Scripts in `@pg-tamil/wasm`.**
  - `test` runs the unit tests only, as `vitest run --exclude test/parity.test.ts`. It uses a CLI flag, not a config-level exclude, so `test rank` and `test:parity` still resolve. It passes in a clean worktree and in the `node` CI job.
  - `test:parity` builds (`wasm-pack build --target nodejs --release`) and then runs `vitest run test/parity.test.ts`.
- **`bindings/wasm/scripts/parity.sh`** runs `cargo run -p parity-gen -- fixtures target/parity/native`, then `pnpm --filter @pg-tamil/wasm test:parity`. It never lists fixture directories itself, so later tasks never edit it, apart from T6.3's pgrx adapter.

- [ ] **Step 1: Write `parity.test.ts`.** It fails when the native directory is missing or any file differs, and prints the first differing line. Also check that `pnpm --filter @pg-tamil/wasm test` passes with no `target/parity/native` present.
- [ ] **Step 2: Implement** the canonical serializer: sorted keys, no whitespace, spans in UTF-16.
- [ ] **Step 3: Run** `bindings/wasm/scripts/parity.sh`. Expected: `parity: N files identical`, exit 0.
- [ ] **Step 4: Commit** `test(parity): native and WASM byte parity`.

### Task T2.3: Next.js Node route smoke test

**Files:**
- Create: `examples/thiruppugazh/app/{next.config.ts,app/layout.tsx,app/page.tsx,app/api/analyze/route.ts}`, `examples/thiruppugazh/app/tests/analyze.spec.ts`

**Interfaces:**
- `GET /api/analyze?q=` returns `{ status: 'ok', letters: string[] }`.
- The route declares `export const runtime = 'nodejs'`.
- `next.config.ts` traces the `.wasm` file into the build output.

- [ ] **Step 1: Write the failing test:** `analyze returns three letters for தமிழ் in a production build`.
- [ ] **Step 2: Run** `pnpm --filter @pg-tamil/app build && pnpm --filter @pg-tamil/app test:e2e`. Expected: FAIL.
- [ ] **Step 3: Implement** the route and the config.
- [ ] **Step 4: Run** the same command. Expected: PASS against `next start`, not `next dev`.
- [ ] **Step 5: Commit** `feat(app): Node route loads WASM core`.

**Gate G2 evidence:** parity output for the Unicode fixtures (the only ones that exist at G2), the production build log, and the test result.

---

## Phase 3 · Tanglish and joins

### Task T3.0: Independent key and query fixtures (Gemini 4 Neon, test author)

**Files:**
- Create: `fixtures/keys/v1.jsonl` (at least 80 cases), `fixtures/queries/v1.jsonl` (at least 30 cases)

**Interfaces:**
- **Consumes:** `contracts.md` C1 and C5–C9, and `specs/reference/keys_oracle.py`, and nothing else. Use brief 7.3.

- [ ] **Step 1: Write the key cases.** Cover:
  - every row of the C5 and C6 tables;
  - every C6 context row, each with one case where it fires and one where it does not;
  - the first-match-wins order;
  - every C7 step, including `aaae → ae`;
  - conjunct expansion.

  Produce the values with the oracle (`source: "oracle"`). Add at least 15 hand-derived cases (`source: "hand"`).
- [ ] **Step 2: Write the query cases.** Cover:
  - every C8 variant kind;
  - both caps: a 10-token Latin query gives at most 8 variants, and 201 scalars gives `expect_error: "QueryTooLong"`;
  - `EmptyQuery`;
  - the fuzzy minimum;
  - all nine C8 golden rows, and the capped `kandam pazham oattam thaye murugane` example.

  Arrays are compared exactly, in order.
- [ ] **Step 3: Validate** that the JSONL parses, as in T1.4.
- [ ] **Step 4: Commit** `test(fixtures): independent key and query fixtures`.

### Task T3.1: `compact_ascii`

**Files:** Create `crates/tamil-search/src/compact.rs`. Test `crates/tamil-search/tests/compact.rs`.

**Interfaces:**
- `pub fn compact_ascii(normalized: &str) -> String` (C5).
- `pub fn compact_ascii_indexed(normalized: &str) -> (String, Vec<CodeUnit>)` (C5).
- The decoder `fn decode` is test-only.

- [ ] **Step 1: Write the failing tests:**
  - every C5 golden row;
  - `drops_latin_digits_and_spaces`: `"முருகன் temple 12"` → `"murukaQ"`;
  - `ksha_expands`: `க்ஷே` → `kSE`;
  - `code_units_cover_output_exactly`;
  - the proptest `decode(compact_ascii(s)) == tamil_letters_only(s)`.
- [ ] **Step 2: Run** `cargo test -p tamil-search --test compact`. Expected: FAIL.
- [ ] **Step 3: Implement** with lookup tables taken from C5.
- [ ] **Step 4: Run** the tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(search): compact_ascii key`.

### Task T3.2: `roman_key`

**Files:** Create `crates/tamil-search/src/roman.rs`. Test `crates/tamil-search/tests/roman.rs`.

**Interfaces:**
- `pub fn roman_key(normalized: &str) -> String` (C6).
- `pub fn roman_key_indexed(normalized: &str) -> (String, Vec<Option<usize>>)` (C6).

- [ ] **Step 1: Write the failing tests:**
  - every C6 golden row;
  - one test per context row, named `context_<n>_<consonant>`, plus a negative case for each;
  - `latin_tokens_lowercased_and_kept`: `முருகன் Temple` → `murugan temple`;
  - `unsearchable_latin_token_kept`: `é test` → `é test`, because C6 does not apply C8's searchability filter;
  - `empty_transliteration_omitted`: a stray-mark-only Tamil token adds nothing, not even a space;
  - `context_does_not_cross_tokens`: `அங் கம்` romanizes with `ng` and then `k`;
  - `indexed_provenance_points_to_units`.
- [ ] **Step 2: Run** `cargo test -p tamil-search --test roman`. Expected: FAIL.
- [ ] **Step 3: Implement.** Process each token independently over its expanded units, evaluating the C6 rows top to bottom.
- [ ] **Step 4: Run** the tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(search): roman_key transliteration`.

### Task T3.3: `roman_skeleton`

**Files:** Create `crates/tamil-search/src/skeleton.rs`. Test `crates/tamil-search/tests/skeleton.rs`.

**Interfaces:**
- `pub fn roman_skeleton(roman: &str) -> String` (C7).
- `pub fn roman_skeleton_indexed(roman: &str, prov: &[Option<usize>]) -> (String, Vec<Range<usize>>)` (C7).

- [ ] **Step 1: Write the failing tests:**
  - every C7 golden row;
  - `ay_is_not_folded`: `thaayaar` → `tayar`;
  - `single_application_aaae`: `roman_skeleton("aaae") == "ae"`;
  - `vowel_rules_are_sequential_passes`: `aae` → `e`, `aee` → `ai` and `paei` → `pai`. A single combined pass would give `ae`, `e` and `pei`;
  - the proptest `output_is_lowercase_ascii_letters`: for any `String` input, every output byte is in `a`–`z`;
  - `indexed_ranges_are_monotone`.
- [ ] **Step 2: Run** `cargo test -p tamil-search --test skeleton`. Expected: FAIL.
- [ ] **Step 3: Implement** the six steps in order. In steps 2–4, each listed rule is its own left-to-right, non-overlapping pass over the whole string, in the listed order (C7 pass semantics).
- [ ] **Step 4: Run** the tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(search): roman_skeleton retrieval key`.

### Task T3.5: Document keys, song terms, `TermStats`

**Files:** Create `crates/tamil-search/src/keys.rs` and `crates/tamil-search/src/stats.rs`. Test `crates/tamil-search/tests/keys.rs` and `crates/tamil-search/tests/key_fixtures.rs`.

**Interfaces:**
- `line_keys` and `song_terms` (C9).
- `TermStats`, exactly as in C10: `empty`, `new`, `song_count`, `idf_bp` and `df_ratio_ubiquitous`.

- [ ] **Step 1: Write the failing tests:**
  - `opening_line_keys`: all four fields match the C5–C7 goldens.
  - `line_over_4096_bytes_is_input_too_large` and `song_over_65536_bytes_is_input_too_large`.
  - `song_terms_dedup_sorted_skip_over_512_bytes`.
  - `idf_bp_formula`: with N = 5, df = 5 gives 0 and df = 1 gives 8000.
  - `empty_stats_idf_is_10000`.
  - `df_above_n_is_stats_invalid`.
  - `ubiquitous_boundary` (CR-17): with N = 25, df = 5 is not ubiquitous and df = 6 is. With N = 5, df = 4 is not and df = 5 is.
  - `idf_lookup_by_skeleton_takes_max_df`: with N = 5, பள்ளி at df 3 and பல்லி at df 1 both have skeleton `pali`, so `idf_bp("pali")` is 4000.
  - `zero_df_is_stats_invalid`.
  - `key_fixtures.rs` runs every case in `fixtures/keys/v1.jsonl`.
- [ ] **Step 2: Run** `cargo test -p tamil-search --test keys --test key_fixtures`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `cargo test -p tamil-search`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(search): document keys and term statistics`.

### Task T3.4: Query plan and bounded variants

**Files:**
- Create: `crates/tamil-search/src/plan.rs`, `crates/tamil-search/src/bundle.rs`, `crates/tamil-search/build.rs`, `resources/rules/v1/bundle.toml` (C13)
- Test: `crates/tamil-search/tests/plan.rs`, `crates/tamil-search/tests/query_fixtures.rs`

**Interfaces:**
- `plan_query`, `QueryPlan`, `Variant`, `VariantToken`, `VariantKind` and `Fragment`, exactly as in C8.
- `pub const BUNDLE_SHA256: &str`.

- [ ] **Step 1: Write the failing tests:**
  - all nine C8 golden rows and the capped example, with arrays equal in order and including cost and kind;
  - `query_too_long_201_scalars` and `empty_query_after_trim`;
  - `two_latin_letters_disable_fuzzy` (`"ab"`);
  - `ten_token_latin_query_caps_at_eight`;
  - `spelling_work_cap_is_64_pops`: an instrumented counter;
  - `mixed_query_no_cross_script_sandhi`: `முத்தை tharu` has no gemination variant;
  - `elision_before_a_gives_inherent_vowel`: `காட்டு அரசு` gives compact patterns `[kATTuxaracu/0/literal, kATTaracu/400/elision]`;
  - `plan_is_deterministic`: the serialized JSON is equal across two calls;
  - `c18_plan_example_exact`: the native JSON for `muthai tharu pathi` equals the C18 example;
  - `elision_variant_token_covers_both_sources`: for `அத்திக்கு இறை`, the elision variant has one token with `source_tokens` 0..2;
  - `punctuation_breaks_adjacency`: `அத்திக்கு, இறை` has no elision variant;
  - `latin_is_lowercased`: `MUTHAI` plans exactly like `muthai`;
  - `no_latin_elision_after_non_ascii`: `éu irai` has no elision variant;
  - `stray_mark_only_token_not_searchable`: `\u{0BBF} muthai` has exactly one token;
  - `fragments_carry_idf_and_ubiquity`: with the sample statistics, `பெருமாளே` has `idf_bp` 0 and `ubiquitous` true;
  - `query_fixtures.rs` runs every case in `fixtures/queries/v1.jsonl`.
- [ ] **Step 2: Run** `cargo test -p tamil-search --test plan --test query_fixtures`. Expected: FAIL.
- [ ] **Step 3: Implement** per C8. Embed the bundle with `include_str!` and compute `BUNDLE_SHA256` in `build.rs`.
- [ ] **Step 4: Run** the tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(search): query plan with bounded variants`.

### Task T3.6: Verified tiers and letter alignment

**Files:** Create `crates/tamil-search/src/align.rs` and `crates/tamil-search/src/types.rs`. `types.rs` holds all C10 types, with serde exactly as in C18: `ByteSpan`, `Branch`, `AliasMatch`, `AliasHit`, `Candidate`, `Tier`, `Evidence`, `MatchKind`, `Verified`, `RankedLine`, `RankedSong`, `RankStatus` and `Ranking`. Test `crates/tamil-search/tests/align.rs` and `crates/tamil-search/tests/serde_examples.rs`.

**Interfaces:**
- `verify` follows C10. It covers the verified tiers (ExactOriginal, ExactNormalized, Compact and SandhiRule) only.
- Spans are bytes into `original_line`. They are sorted, non-overlapping and letter-aligned.

- [ ] **Step 1: Write the failing tests:**

```rust
const L: &str = "முத்தைத்தரு பத்தித் திருநகை";
#[test] fn compact_match_spans_whole_letters() { let v = verify(&plan("முத்தைத் தரு"), L).unwrap(); assert_eq!(v.tier, Tier::Compact); assert_eq!(v.spans, [0..33]); }
#[test] fn literal_match_is_exact_original() { assert_eq!(verify(&plan("பத்தித் திருநகை"), L).unwrap().tier, Tier::ExactOriginal); }
#[test] fn gemination_variant_is_sandhi_tier() { assert_eq!(verify(&plan("முத்தை தரு"), L).unwrap().tier, Tier::SandhiRule); }
#[test] fn elision_variant_is_sandhi_tier() { let v = verify(&plan("அத்திக்கு இறை"), "அத்திக்கிறை சத்திச் சரவண").unwrap(); assert_eq!(v.tier, Tier::SandhiRule); assert_eq!(v.spans, [0..33]); }
#[test] fn compact_hit_ending_mid_letter_is_rejected() { assert!(verify(&plan("பத்"), "பதி").is_none()); }
#[test] fn mixed_query_never_compact_tier() { assert!(verify(&plan("muthai தரு"), L).is_none()); }
#[test] fn pasted_decomposed_zwj_line_highlights_whole_letters() {
    let pasted = "க\u{0BC6}\u{200D}\u{0BBE}டு முருகா";
    let v = verify(&plan("கொடு"), pasted).unwrap();
    assert_eq!(v.tier, Tier::ExactNormalized);
    assert_eq!(v.spans, [0..18]);
}
```

  `plan(q)` is `plan_query(q, V1, &TermStats::empty()).unwrap()`. The span `0..33` is 11 scalars × 3 bytes. The span `0..18` covers க, ெ, ZWJ, ா, ட and ு, at 3 bytes each.

  For the mixed query, the verified tiers must not apply, because the plan is not `tamil_only`. `verify` returns `None`.

  Add these tests as well:
  - `leftmost_aligned_occurrence_wins`: `தம` against `தமி தம`, where the first occurrence is unaligned because it is followed by `ி`, gives ExactOriginal with span `[10,16)`;
  - `serde_examples.rs`: the C18 `Candidate` and `Ranking` examples round-trip byte for byte through the canonical serializer.
- [ ] **Step 2: Run** `cargo test -p tamil-search --test align`. Expected: FAIL.
- [ ] **Step 3: Implement** the C10 verification steps 1–4. Map each hit through code units, then C3 units, then normalized bytes, then the C2 provenance map.
- [ ] **Step 4: Run** the tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(search): verified tiers with letter-aligned spans`.

### Task T3.7: WASM search exports and parity

**Files:**
- Modify: `bindings/wasm/src/lib.rs`, `bindings/wasm/ts/index.ts`, `crates/parity-gen/src/main.rs`, `bindings/wasm/test/parity.test.ts`
- Test: `bindings/wasm/test/search.test.ts`

**Interfaces:**
- **TypeScript exports.** All return `Result<…>` envelopes, and their spans are UTF-16 `JsonSpan`s.
  - `planQuery(query, version, stats: { song_count: number; terms: [string, number][] })`
  - `lineKeys(line, version)`
  - `songTerms(lines: string[], version)`
  - `verify(planJson, originalLine)`
  - `rank(planJson, candidates)`: stubbed here as `{ ok: false, error: { code: 'NotImplemented' } }`.
- **Span input.** `verify` and `rank` accept `"byte"` or `"utf16"` spans in their input and convert them as C12 states.
- **`BUNDLE_SHA256`** carries its real value from this task on.
- **Parity** now also covers `fixtures/keys` and `fixtures/queries`.

- [ ] **Step 1: Write the failing tests:**
  - `lineKeys golden for opening line`;
  - `planQuery golden skeleton for muthai tharu pathi`;
  - `verify returns utf16 span 0..11 for முத்தைத் தரு`;
  - `verify accepts the plan exactly as planQuery returned it` (UTF-16 token spans, C12);
  - `verify accepts a byte-span plan`, in native JSON from `fixtures/queries`;
  - `span unit other than byte or utf16 gives InvalidInput`;
  - `token utf16 offset inside a surrogate pair gives InvalidInput`;
  - `BUNDLE_SHA256 is 64 hex chars`.
- [ ] **Step 2: Run** `pnpm --filter @pg-tamil/wasm test`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the tests, then `bindings/wasm/scripts/parity.sh`. Expected: both PASS.
- [ ] **Step 5: Commit** `feat(wasm): search exports with parity`.

**Gate G3.** G3 has two stages:

1. **Provisional, after T3.7.** Key and query fixtures are green, and parity is green.
2. **Final.** This is required before T4.5. It runs after T4.2b, and its single rule and procedure are under "Gate G3 final" after T4.2b.

Hit@1 for these spellings is a G4 criterion.

---

## Phase 4 · Retrieval and ranking

### Task T4.0: Independent ranking fixtures (Gemini 4 Neon, test author)

**Files:** Create `fixtures/ranking/v1.jsonl` (at least 25 cases).

**Interfaces:**
- **Consumes:** `contracts.md` C1, C8, C10, C17 and C18, and the oracle for plans (`--plan-tokens`). Use brief 7.3.
- **Format.** Every case is complete native JSON (C18): a `plan`, its `candidates`, and the `expect` Ranking, with byte spans.

- [ ] **Step 1: Write hand-computed cases.** Cover each of these:
  - every tier;
  - the bonus `499*cov/10000`;
  - the C10 approximate golden (6873, span `[0,55)`);
  - the ubiquitous cap: N = 5 with df = 5, and the 20% boundary;
  - zero total IDF;
  - deduplication by line;
  - the tie order;
  - suggestions only when there are no results;
  - cross-line songs at 7000 and at 6000;
  - a cross-line song where one line verifies every fragment, which must not qualify;
  - a cross-line song where every fragment is ubiquitous, which is capped;
  - a song-only success: status `ok` with empty `results`;
  - an invalid alias span;
  - a compact-matched alias on a mixed query, which earns no Alias tier;
  - an elision variant scored with merged-token weights;
  - `RareTerm` emitted and not emitted;
  - a Branch C candidate missing `variant_index`.

  Show the arithmetic for each case in a `"note"` field.
- [ ] **Step 2: Validate** the JSONL. **Commit** `test(fixtures): independent ranking fixtures`.

### Task T4.1a: Rules registration, song write, term statistics

**Files:** Create `examples/thiruppugazh/lib/db/{client.ts,rules.ts,write.ts,stats.ts}` and `examples/thiruppugazh/importer/src/importWithKeys.ts`. Modify `examples/thiruppugazh/importer/src/import.ts` (refactor only: extract `writeSource(client, manifest)` and keep `importEdition` unchanged), `examples/thiruppugazh/importer/src/cli.ts` (switch to `importEditionWithKeys`) and `examples/thiruppugazh/importer/package.json` (add the export `"./with-keys": "./src/importWithKeys.ts"`). Test `examples/thiruppugazh/lib/db/test/{write,stats}.test.ts`.

**Interfaces:**
- **Consumes:** `@pg-tamil/wasm` (`lineKeys`, `songTerms`, `RULES_VERSION`, `BUNDLE_SHA256`) and the importer (T0.3).
- **`getPool(role: 'reader' | 'writer'): Pool`.**
  - Locally it uses `pg`. When `DATABASE_DRIVER=neon`, it uses the `Pool` from `@neondatabase/serverless`.
  - The URLs come from `DATABASE_URL_READER` and `DATABASE_URL_WRITER`.
- **`withTransaction<T>(pool, fn)`.** It runs `BEGIN`, then `COMMIT`, or `ROLLBACK` on any throw.
- **`ensureRulesVersion(c)`.**
  - It upserts `rules_versions(version = 1, profile = 'literature', bundle_sha256 = BUNDLE_SHA256, status = 'active', activated_at = now())`.
  - If a row exists with a different hash, it throws `RulesBundleMismatch`.
- **`prepareSong(lines): PreparedSong`.** It is pure and runs outside any transaction. It computes the `lineKeys` for every lyric line and the `songTerms`. Any analysis error aborts before the transaction opens.
- **`writeDerived(c, songId, prepared, revision)`.** It runs inside a transaction that already holds the song row lock.
  - It upserts `line_search` (`source_revision = revision`) and `song_search`.
  - It deletes derived rows of lines that no longer exist or are no longer lyric.
- **`writeTermStats(c, version, editionId)`** (CR-18). Inside the caller's transaction, it recomputes `term_stats` and `corpus_stats`, and sets `rebuilt_at = now()`. An import or an edit calls it last, so the text, the keys and the statistics are saved together or not at all. The caller calls `invalidateTermStats(editionId)` after the commit.
- **`rebuildTermStats(pool, version, editionId)`.** The same in a transaction of its own, followed by `invalidateTermStats(editionId)`. A backfill calls it at the end for every edition it touched, and running the backfill again repeats it.
- **`loadTermStats(pool, version, editionId)` and `invalidateTermStats(editionId)`**, in `lib/db/stats.ts`.
  - `loadTermStats` returns the C10 `TermStats` JSON and caches it per `(version, editionId)` for at most 60 seconds.
  - `invalidateTermStats` clears that edition's entries in this process.
  - Other processes see new statistics within 60 seconds. Stale statistics change IDF weights only, never which rows are eligible.
  - Both live here, so T4.4a consumes them and never edits Lane B files.
- **Package exports.** The `"./source"` export from T0.3 is left unchanged: it still points to `src/import.ts`, which never loads `importWithKeys.ts` or `@pg-tamil/wasm`. `importEditionWithKeys` is exported only as `@pg-tamil/importer/with-keys`. T0.5, T4.2a and the `sql` CI job keep importing `./source`, so they never need a WASM build.
- **No package cycle.** `@pg-tamil/importer` depends on `@pg-tamil/lib` at runtime, for `importWithKeys.ts`. Runtime source in `@pg-tamil/lib` never imports `@pg-tamil/importer`; only its tests may.
- **`importEditionWithKeys(pool, dir): Promise<ImportReport>`**, in `importer/src/importWithKeys.ts`. The importer CLI, T4.1a–c, T4.2b, G3 final and T4.4a use it. T0.3's `importEdition` stays source-only.
- **Import protocol** of `importEditionWithKeys`:
  1. Parse the manifest, then call `prepareSong` for **every** song, all outside any transaction.
  2. Open one transaction. Call `ensureRulesVersion`, then `writeSource` to insert the edition, songs and lines. For each song, take `SELECT … FOR UPDATE` on its row, then call `writeDerived`. Then call `writeTermStats`. Commit.
  3. Call `invalidateTermStats`.

- [ ] **Step 1: Write the failing tests.** Run them through PgBouncer on port 64317.
  - `import derives keys equal to fixture golden`.
  - `rules version registered with profile literature; mismatched hash throws`.
  - `analysis error in any song aborts before the transaction (no rows)`.
  - `heading lines get no line_search row`.
  - `failure inside withTransaction leaves no partial rows`.
  - `other-edition import keeps rows and stats separate`.
  - `term_stats counts பெருமாளே in 5 of 5 songs and பள்ளி in 1`, and `corpus_stats song_count is 5`.
  - `rebuildTermStats invalidates the cached TermStats`: load, rebuild with a changed df, load again, and see the new value without waiting 60 seconds.
  - `importEdition stays source-only`: after T4.1a, `importEdition` still writes no `line_search` rows. Loading `@pg-tamil/importer/source` in a fresh process does not load `@pg-tamil/wasm`; check with the module cache or a resolver hook.
- [ ] **Step 2: Run** `pnpm --filter @pg-tamil/lib test write stats`. Expected: FAIL.
- [ ] **Step 3: Implement.** Keep each statement a single parameterized statement.
- [ ] **Step 4: Run** the tests, then `pnpm --filter @pg-tamil/importer test` and `pnpm --filter @pg-tamil/sql test`, because `import.ts`, `cli.ts` and the package exports changed. Expected: PASS.
- [ ] **Step 5: Commit** `feat(db): rules registration, transactional song write and term statistics`.

### Task T4.1b: Line edits with revision guard

**Files:** Create `examples/thiruppugazh/lib/db/edit.ts`. Test `examples/thiruppugazh/lib/db/test/edit.test.ts`.

**Interfaces:**
- **`editLine(pool, lineId, newText, expectedRevision, hooks?: { onLocked?: () => Promise<void> }): Promise<{ revision: number }>`.**
  1. Read the song's lines, apply the edit in memory, and call `prepareSong`, all outside the transaction.
  2. In one transaction, lock the song row `FOR UPDATE` and call `onLocked`.
     - If `songs.revision ≠ expectedRevision`, throw `RevisionConflict`.
     - If the song's line texts changed since step 1, also throw `RevisionConflict`.
  3. Update the text, set `songs.revision = expectedRevision + 1`, and call `writeDerived` with the new revision. Every lyric line of the song, siblings included, gets the new `source_revision`.
  4. Call `writeTermStats` in the same transaction. After the commit, call `invalidateTermStats`.

- [ ] **Step 1: Write the failing tests:**
  - `editLine bumps revision and rebuilds line and song keys`;
  - `sibling lines carry the new source_revision`;
  - `editLine with stale expectedRevision throws RevisionConflict`;
  - `term stats rebuilt after edit`.
- [ ] **Step 2: Run** `pnpm --filter @pg-tamil/lib test edit`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(db): revision-guarded line edits`.

### Task T4.1c: Revision-safe backfill

**Files:** Create `examples/thiruppugazh/lib/db/backfill.ts`. Test `examples/thiruppugazh/lib/db/test/backfill.test.ts`.

**Interfaces:**
- **`backfill(pool, version, opts)`.**
  - `opts` is `{ batchSize: 200, hooks?: { onPrepared?: (songId) => Promise<void>; onLocked?: (songId) => Promise<void> } }`.
  - It returns a promise of `{ written: number; skippedStale: number }`.
- **Protocol, for each song:**
  1. Outside any transaction, read `(revision, lines)` and call `prepareSong`. Then call `onPrepared`.
  2. In a transaction, run `SELECT revision FROM songs WHERE id = $1 FOR UPDATE`, then call `onLocked`.
  3. If the revision differs from step 1, roll back and count the song in `skippedStale`. Otherwise call `writeDerived` with that revision and commit.
  4. After the run, call `rebuildTermStats` for each edition touched.
- **Why this is safe.** Edits take the same row lock. So an edit either commits before the lock, and the backfill then skips the song, or it waits for the backfill's commit and then overwrites with its newer revision.

- [ ] **Step 1: Write the failing tests:**
  - `edit between prepare and write is skipped`. The test calls `editLine` inside `onPrepared`, then releases. Assert that `skippedStale` is 1 and the edited keys are intact.
  - `edit racing the locked write waits and wins`. Inside `onLocked`, the test starts `editLine` without awaiting it. It asserts the edit is still pending, using a `pg_locks` wait or an unresolved promise after 200 ms, then releases. After both finish, `source_revision` is the edit's revision and the keys match the new text.
  - `backfill writes every unedited song`.
- [ ] **Step 2: Run** `pnpm --filter @pg-tamil/lib test backfill`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(db): revision-safe backfill`.

### Task T4.2a: Candidate SQL files and plan tests

**Files:** Create `sql/candidates/{a_literal,b_compact,c_skeleton,d_song,e_alias}.sql`, exactly as in C15. Test `sql/tests/candidates.test.ts` and `sql/tests/plans.test.ts`.

**Interfaces:**
- Five SQL files, each a single statement with the C15 parameters and projection.
- Tests import the sample editions with `importEdition` from `@pg-tamil/importer/source` (T0.3). They then insert `line_search` and `alias_search` rows directly, with key values computed by `keys_oracle.py` and checked in as `sql/tests/fixtures/sample-keys.json`. This keeps the task independent of the WASM build.

- [ ] **Step 1: Write the failing tests:**
  - One per branch on the sample edition, asserting the expected `line_no`.
  - `isolation_other_edition`: the same line in `other-edition` is never returned.
  - `isolation_stale_revision`: a row with `source_revision < songs.revision` is never returned.
  - `isolation_non_lyric`: the heading line is never returned.
  - `isolation_two_versions_populated`: version 2 rows inserted with `status = 'backfilling'` never appear in a version 1 query.
  - `branch_c_ties_are_kept_then_trimmed`: 70 rows tie on distance; at most 50 are returned for that variant.
  - `branch_c_picks_lowest_distance_then_variant_index`.
  - `branch_c_global_limit_100`.
  - `branch_d_cross_line_muthai_saravana`: patterns `['%muttY%', '%caravaNa%']` return lines 1 and 2 of song 6 only.
  - `branch_d_requires_all_fragments`.
  - `branch_d_null_pattern_ignored`: a fragment with both patterns null matches nothing.
  - `branch_d_song_and_line_limits`.
  - `branch_e_excludes_unapproved_and_hash_mismatch`.
  - `branch_e_wrong_version_alias_key_ignored`: an alias key that exists only at version 2 is not returned for version 1, even when the line keys are version 1.
  - `branch_e_matched_by`: returns `compact` when the compact array matches, and `skeleton` otherwise.
  - `plans.test.ts`, on 20,000 synthetic rows, with `enable_seqscan = off` set inside that test's own session:
    - `EXPLAIN` of B mentions `line_compact_trgm`;
    - C mentions `line_skeleton_gist` and `Order By`;
    - the equality lookup mentions `line_normalized_eq`.
- [ ] **Step 2: Run** `pnpm --filter @pg-tamil/sql test candidates plans`. Expected: FAIL.
- [ ] **Step 3: Implement** the SQL.
- [ ] **Step 4: Run** the tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(sql): candidate branches A-E`.

### Task T4.2b: Candidate executor

**Files:** Create `examples/thiruppugazh/lib/search/candidates.ts`. Test `examples/thiruppugazh/lib/search/test/candidates.test.ts`.

**Interfaces:**
- **`fetchCandidates(pool, plan, version, editionId): Promise<Candidate[]>`.**
  - It builds the parameters exactly as in the C15 "When it runs" and "Inputs" columns.
  - It runs the branches that apply concurrently, one statement each.
  - It concatenates the results in branch order A to E and maps each row to a C10 `Candidate`, in native JSON shape. Alias spans stay `"unit": "byte"`. WASM `rank` accepts them as they are (C12), so the executor never converts spans.
- **SQL text.** It is imported from `sql/candidates/*.sql` at build time and never concatenated.

- [ ] **Step 1: Write the failing tests:**
  - per-branch results on the sample edition, with keys written by T4.1a;
  - `like_metacharacters_are_escaped`: a query containing `%` or `_` matches nothing extra;
  - `branch_skipping_rules`: no literal means no A; short patterns mean no B; no fuzzy, or no skeleton variants, means no C; one fragment means no D; a mixed query sends `'{}'` as E's `$1`;
  - `branches_work_through_pgbouncer_transaction_mode`: two searches run back to back on a 64317 pool of size 2, with no `prepared statement` error.
- [ ] **Step 2: Run** `pnpm --filter @pg-tamil/lib test candidates`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(search): candidate executor`.

**Gate G3 final.** It needs T4.2b and the Q.1 spellings: at least 10 opening-line spellings from at least 5 readers.

1. Import the H0 pilot edition with keys, using T4.1a.
2. For each spelling, run `planQuery` and then `fetchCandidates`.
3. **Pass rule (the only G3 final rule):** each spelling has the opening line among its actual Branch C candidates (per-variant top 50, via `planQuery` then `fetchCandidates`) on the pilot corpus, **and** that candidate's `skeleton_distance_bp` is at most 3500 (`<<->` distance ≤ 0.35). Both conditions are needed. On a 20-song pilot, about half of all lines fall inside a top 50, so being in the candidates alone proves little.
4. Report a table of each spelling, its literal skeleton, the `skeleton_distance_bp` of the opening-line candidate, and the candidate's rank within Branch C.

### Task T4.3: Ranking, highlighting, ranking parity

**Files:**
- Create: `crates/tamil-search/src/rank.rs`, `crates/tamil-search/src/approx.rs`
- Modify: `bindings/wasm/src/lib.rs` and `bindings/wasm/ts/index.ts` (replace the `rank` stub), `crates/parity-gen/src/main.rs`, `bindings/wasm/test/parity.test.ts` (add `fixtures/ranking`). These are Lane D files, which T4.3 holds as an **ownership exception**. No Lane D task runs in the same wave.
- Test: `crates/tamil-search/tests/rank.rs`, `crates/tamil-search/tests/ranking_fixtures.rs`, and `bindings/wasm/test/rank.test.ts` (Create, also under the exception). It holds the WASM `rank` tests, including the WASM half of `invalid_alias_span_ignored`.

**Interfaces:**
- `rank(plan, candidates)` follows C10 exactly, including approximate matching, evidence, display spans, songs, cross-line qualification and suggestions.

- [ ] **Step 1: Write the failing tests:**
  - `approximate_score_golden`: score 6873.
  - `approximate_span_golden`: span bytes `[0,55)`.
  - `compound_line_matches_split_query`: `cov = 10000` and `ord = 10000`.
  - `single_token_query_order_is_full`: `திருனகை` gives `ord = 10000` and is accepted.
  - `exact_beats_approximate`.
  - `verified_bonus_is_499_scaled`.
  - `palli_tamil_prefers_exact_spelling`: for `பள்ளி`, S2/1 ranks above S3/1, or S3/1 is absent.
  - `palli_latin_returns_both`: with N = 5 and df = 1, both S2/1 and S3/1 are in `results`.
  - `ubiquitous_term_alone_abstains`: `பெருமாளே` with N = 5 and df = 5 gives `NoConfidentMatch`, and `suggestions` has at most 3 entries.
  - `rare_term_at_20_percent_not_capped`.
  - `zero_total_idf_caps`.
  - `dedup_keeps_best_per_line`.
  - `two_aliases_same_line_lower_alias_id_wins`: two Branch E candidates on one `line_id` with equal score keep the lower `alias_id`.
  - `ties_break_by_song_then_line`.
  - `short_query_needs_6500`.
  - `cross_line_song_scores_7000_compact_6000_skeleton`.
  - `cross_line_requires_two_lines`: a song where one line verifies every fragment is not a cross-line song.
  - `cross_line_all_ubiquitous_capped`: query `முத்தை சரவண` on song 6 (lines 1 and 2, two distinct fragments on two different lines) with synthetic `TermStats` `{"song_count": 20, "terms": [["முத்தை", 5], ["சரவண", 5]]}`. Both fragments are ubiquitous (at least 5 songs, and `5 * 5 > 20`). The song passes two-line qualification but is capped at 4999, so `songs = []` and the status is `NoConfidentMatch`. The control is `song_only_success_status_ok` below, which uses the same query with the real sample stats.
  - `song_only_success_status_ok`: `முத்தை சரவண` gives `Ok`, `results = []`, song 6 at 7000 with `cross_line` and lines `[1, 2]`, and no suggestions.
  - `cross_line_merges_with_line_result`: on a tie, the line's `match_kind` wins.
  - `evidence_table`: one case per tier, plus `OrderedTerms` absent for a single token and `RareTerm` present only when `stats_song_count >= 5`.
  - `elision_variant_weights_use_max_source_idf`.
  - `invalid_alias_span_ignored`, in Rust and through WASM with an unconvertible UTF-16 alias span (C12). Both give the same `Ranking`.
  - `compact_alias_on_mixed_query_not_alias_tier`.
  - `ranking_fixtures.rs` runs every case in `fixtures/ranking/v1.jsonl`.
- [ ] **Step 2: Run** `cargo test -p tamil-search --test rank --test ranking_fixtures` and `pnpm --filter @pg-tamil/wasm test rank`. Expected: FAIL.
- [ ] **Step 3: Implement** with `u64` integer arithmetic only.
- [ ] **Step 4: Run** `cargo test -p tamil-search && pnpm --filter @pg-tamil/wasm test && bindings/wasm/scripts/parity.sh`. Parity now also covers `fixtures/ranking`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(search): integer ranking, highlighting and abstention`.

### Task T4.4a: Search service composition

**Files:** Create `examples/thiruppugazh/lib/search/{search.ts,editions.ts}` and `fixtures/search/plan-table.jsonl`. Test `examples/thiruppugazh/lib/search/test/search.test.ts`.

**Interfaces:**
- **Consumes:** `planQuery` and `rank` (WASM), `fetchCandidates` (T4.2b), `getPool('reader')`, and `loadTermStats` (T4.1a, `lib/db/stats.ts`).
- **`search(q, opts: { edition: string; signal?: AbortSignal }): Promise<SearchResponse>`.** The response is shaped as C11, WASM `rank` already returns UTF-16 spans (C18), so `search` does no span conversion of its own.
- **`searchDetailed(q, opts): Promise<{ response: SearchResponse; candidates: { song_number: string; line_no: number }[] }>`.** It is internal and exposes the pre-ranking candidate list for Run D's candidate recall. `search` is `searchDetailed(...).response`.
- **`resolveEdition(code)`.** It reads `EDITION_REVISIONS`. A missing code throws `UnknownEdition`.
- **Term statistics** come from `loadTermStats` (T4.1a). T4.4a adds no cache of its own.
- **Editions.**
  - Edition resolutions are cached for the life of the process, because editions are immutable.
- **`fixtures/search/plan-table.jsonl`** holds these C17 cases on the sample edition:

  | Query | Expectation |
  |---|---|
  | `பத்தித் திருநகை` | `expect_first` 6/1 |
  | `முத்தைத் தரு` | `expect_first` 6/1 |
  | `முத்தை தரு` | `expect_first` 6/1 |
  | `muthai tharu pathi` | `expect_first` 6/1, `expected_spans: [{start: 0, end: 19, unit: "utf16"}]` |
  | `அத்திக்கு இறை` | `expect_first` 6/2 |
  | `திருனகை` | `expect_first` 6/1 |
  | `முத்தை சரவண` | `expect_status: "ok"`, `expect_no_results: true`, `expect_song` 6 with `match_kind: "cross_line"` and supporting lines `[1, 2]` |
  | `palli` | `expect_top_k` 5, containing S2/1 and S3/1 |
  | `பள்ளி` | `expect_first` S2/1 |
  | `பெருமாளே` | `expect_status: "no_confident_match"` |
  | `திருப்புகழ் மாதிரி` | `expect_status: "no_confident_match"` (heading) |

- [ ] **Step 1: Write the failing tests:**
  - every plan-table row;
  - `mixed_script_query_finds_opening_line`: `muthai தரு` puts 6/1 in the top 5;
  - `unknown edition throws UnknownEdition`;
  - `other-edition results never leak into pilot-edition search`.
- [ ] **Step 2: Run** `pnpm --filter @pg-tamil/lib test search`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(search): search service`.

### Task T4.4b: HTTP route, deadline, rate limit

**Files:** Create `examples/thiruppugazh/app/app/api/search/route.ts` and `examples/thiruppugazh/lib/search/rateLimit.ts`. Test `examples/thiruppugazh/app/tests/search.spec.ts`.

**Interfaces:**
- **`GET /api/search?q=&edition=`** follows C11.
  - The client deadline is 3 seconds, through `AbortController`, and the role-level `statement_timeout` also applies.
  - Errors map to the C11 status codes.
- **`rateLimit`** is an in-memory token bucket allowing 30 requests per minute per IP. A code comment documents its limits when several instances run.

- [ ] **Step 1: Write the failing tests** against `next start`:
  - `muthai tharu pathi returns 6/1 with utf16 span 0..19`;
  - `query of 201 chars returns 400 QueryTooLong`;
  - `unknown edition returns 400 UnknownEdition`;
  - `31st request in a minute returns 429`.
- [ ] **Step 2: Run** `pnpm --filter @pg-tamil/app build && pnpm --filter @pg-tamil/app test:e2e search`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(app): search API route`.

### Task T4.5: Run D and decision-gate report

**Files:** Create `benchmarks/thiruppugazh/baselines/src/runD.ts`. The orchestrator creates `docs/gates/G4.md`. Test `benchmarks/thiruppugazh/baselines/test/runD.test.ts`.

**Interfaces:**
- **Consumes:** `search` (T4.4a), the harness (T0.4), and the frozen dev split (Q.6).
- **`runD(pool)`** is a `SearchSystem` built on `searchDetailed`. It reports candidates, lines, songs and abstention.
- **`pnpm bench:compare --runs C,D --split dev`** writes a report with, per category:
  - Hit@1, Hit@5 and MRR, with Wilson confidence intervals;
  - a paired, song-family-clustered bootstrap of D − C;
  - McNemar p-values;
  - candidate recall;
  - the negative false-confident rate.
- **The test split.** `bench:compare` never opens it. Only `bench:report --split test --final` does (CR-16). The T0.4 `loadLabels` guard also applies. CLI code builds the label path as `${split}.jsonl` through `labels.ts` and never contains the literal `test.jsonl`, so the Q.4 freeze check passes.

- [ ] **Step 1: Write the failing tests:**
  - `runD answers plan-table queries at rank 1 where expected`;
  - `bench:compare never opens the held-out split, even with an authorization`.
- [ ] **Step 2: Run** `pnpm --filter @pg-tamil/baselines test runD`. Expected: FAIL.
- [ ] **Step 3: Implement**, then run the comparison on the dev split.
- [ ] **Step 4: Verify** that the report exists and states each G4 criterion as met or not met.
- [ ] **Step 5: Commit** `feat(bench): run D and comparison report`.

**Gate G4 criteria.** These are measured on the dev split, on unseen, non-alias queries.

1. **Tanglish and typo improvement.** The lower bound of the 95% paired-bootstrap CI of D − C Hit@5 is above 0 for `tanglish`, and separately for `typo`.
2. **Candidate recall.** It is at least 90% for `tanglish` and for `typo`.
3. **Negative false-confident rate.** It is at most 10%, with the Wilson upper bound reported.
4. **Opening-line spellings.** All spellings from G3 final reach Hit@1.
5. **Exact Tamil.** Hit@1 is 100%.

Process:

- The orchestrator writes `docs/gates/G4.md`.
- The advisor gives GO or NO-GO at `xhigh`, and the project owner signs off.
- NO-GO opens a re-plan. Phase 6 is already on `main`, so the owner then also decides whether to revert it.
- Before release (G8), `bench:report --split test --final` compares the runs once on the held-out test split. The G8 criteria apply to that run.

---

## Phase 5 · Reference app

### Task T5.1: Search UI, song context, feedback

**Files:** Modify `examples/thiruppugazh/app/app/page.tsx` (created in T2.3). Create `app/song/[edition]/[number]/page.tsx`, `app/api/feedback/route.ts` and `app/components/{SearchBox,ResultList,Highlight}.tsx`. Test `examples/thiruppugazh/app/tests/ui.spec.ts`.

**Interfaces:**
- **Search page.**
  - Input is debounced at 250 ms.
  - It renders `original_line` with `<mark>` over the UTF-16 spans.
  - Tamil text carries `lang="ta"` and uses Noto Sans Tamil through `next/font`.
  - The layout works from 360 px wide.
  - **Song-only hits.** When `status` is `"ok"`, `results` is empty and `songs` is not, the page lists each song by number with its `supporting_line_nos`, labels it "Found across lines", and links to `/song/[edition]/[number]?lines=<nos>`. C11 song entries carry no line text, so the song page shows and highlights those lines. It never shows "No confident match" in that case.
- **Song page.** It shows the full song with the matched line highlighted.
- **Feedback.** `POST /api/feedback { query, line_id, verdict, note? }` inserts into `search_feedback` as `tamil_reader`, using its INSERT-only grant. It returns 204.

- [ ] **Step 1: Write the failing tests:**
  - `typing muthai tharu pathi shows the opening line first with mark text முத்தைத்தரு பத்தித்`;
  - `abstain shows "No confident match" for zzzzqq`;
  - `song-only hit for முத்தை சரவண shows song 6 across lines 1 and 2, not "No confident match"`;
  - `feedback button stores a row`;
  - `song page highlights line 1`.
- [ ] **Step 2: Run** `pnpm --filter @pg-tamil/app test:e2e ui`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(app): search UI with highlights and feedback`.

### Task T5.2: Alias review admin

**Files:** Create `examples/thiruppugazh/app/app/admin/aliases/page.tsx`, `app/api/admin/aliases/route.ts` and `examples/thiruppugazh/lib/db/aliases.ts`. The last of these is a Lane B path; T5.2 holds an ownership exception for it. Test `examples/thiruppugazh/lib/db/test/aliases.test.ts` and `examples/thiruppugazh/app/tests/admin.spec.ts`.

**Interfaces:**
- **`proposeAlias(pool, { lineId, spanStartByte, spanEndByte, aliasText, provenance })`.**
  - It validates the span: start < end ≤ length of the line, on char boundaries.
  - It stores `line_sha256` from the current `original_text`.
- **`setAliasState(pool, id, 'approved' | 'disabled')`.**
- **`rebuildAliasSearch(pool, version)`.** Approving an alias derives its `alias_search` keys through WASM `lineKeys(aliasText)`.
- **Admin routes.** They require the `x-admin-token` header to equal `ADMIN_TOKEN` from the environment, compared in constant time.

- [ ] **Step 1: Write the failing tests:**
  - `approved alias is searchable through branch E`;
  - `proposed alias is not searchable`;
  - `editing the line invalidates the alias (line_sha256 mismatch → not returned)`;
  - `invalid span rejected`;
  - `admin route rejects missing token with 401`.
- [ ] **Step 2: Run** the tests. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(app): alias review workflow`.

### Task T5.3: Neon walkthrough and latency regimes

**Files:** Create `docs/neon.md` and `scripts/neon-latency.ts`.

**Interfaces:**
- **Consumes these environment variables**, supplied through **H1** and never committed:
  - `DATABASE_URL_OWNER`: direct, for migrations;
  - `DATABASE_URL_WRITER`: direct;
  - `DATABASE_URL_READER`: pooled;
  - `NEON_API_KEY` and `NEON_PROJECT_ID`, for compute restarts.
- **Writes** `benchmarks/thiruppugazh/reports/neon-latency.json`. This file is carved out of Lane C's `reports/**` and belongs to Lane B from T5.3 on (`orchestration.md` §2).
- **`pnpm neon:latency --queries fixtures/search/plan-table.jsonl`** writes `benchmarks/thiruppugazh/reports/neon-latency.json`.
  - It reports p50 and p95 for three regimes, plus compute size, region, pool mode and suspend timeout.
  - The report never contains a URL, host or credential.

  | Regime | Method |
  |---|---|
  | Warm | 200 runs on warm compute with a warm cache |
  | Cold cache | 20 independent samples. Each restarts the compute through the Neon API, then times the first request only |
  | Resume | 20 independent samples. Each waits past the suspend timeout, then times the first request only |

- [ ] **Step 1: Write `docs/neon.md`.** Cover:
  - creating the project;
  - enabling the three extensions;
  - running the migrations as the owner over the direct URL;
  - creating the roles with SQL (0003), never in the console, and setting `LOGIN PASSWORD` out of band;
  - the three credentials;
  - the branch-per-backfill workflow (plan §5);
  - Vercel environment variables.
- [ ] **Step 2: Implement** the script.
- [ ] **Step 3: Run it against a Neon branch.** This needs H1, including the project owner's sign-off for billable operations: compute restarts and branch creation. Expected: the JSON report has all three regimes. Also verify that `pnpm locale-gate` with `DATABASE_URL=$DATABASE_URL_OWNER` gives `pass: true`.
- [ ] **Step 4: Commit** `docs(neon): walkthrough and latency regimes`. Commit the report, never the URLs.

### Task T5.4: Benchmark report generator

**Files:** Create `benchmarks/thiruppugazh/harness/src/fullReport.ts`.

**Interfaces:**
- **`pnpm bench:report --split dev|test [--final]`.** With `--split test --final` it is the G8 run (CR-16): it loads the frozen aliases and adds the G8 criteria and the research targets. The report contains:
  - runs A–D, per category. Run E needs a server with the extension, so `pnpm bench:native` compares it with D (T6.3);
  - confidence intervals clustered by song family, and paired tests against the strongest baseline;
  - candidate recall, the negative false-confident rate and ambiguous recall;
  - alias-served and unseen results, reported separately;
  - regressions against the previous report in `reports/`;
  - an environment block: hardware, locale-gate JSON, PostgreSQL version, corpus `manifest_sha256`, `BUNDLE_SHA256` and the git SHA.

- [ ] **Step 1: Write the failing test:** `report contains environment block and alias split sections`, run on a synthetic run.
- [ ] **Step 2: Implement.**
- [ ] **Step 3: Run** the test. Expected: PASS. Then run the generator on the dev split.
- [ ] **Step 4: Commit** `feat(bench): full benchmark report`.

**Gate G5 evidence:**

- the green Playwright suite;
- the Neon latency report;
- the full dev report;
- a whole-branch review by a fresh Gemini 4 Neon reviewer run.

---

## Workstream Q · Evaluation corpus

Tooling tasks (Q.2–Q.4) are code. Data tasks (Q.1, Q.5 and Q.6) are human or orchestrator work that uses the tooling.

### Q.1 (project owner): readers and spellings

- Recruit at least 5 Tamil readers, with a target of 10.
- Collect spellings **before** showing readers any generated variants.
- The orchestrator gives readers a CSV template with the columns `query, intended_song_number, intended_line_no, category, annotator`.
- The target is 1,350 queries in the revised plan §6 mix (amendment A10): exact 100, partial 100, spacing 100, tanglish 300, typo 250, literary 100, cross-line 100, negative 200, ambiguous 100.
- Spellings of the opening line go to G3 final as soon as at least 10 from at least 5 readers exist.

### Task Q.2: Label tooling: validation and CSV import

**Files:** Create `benchmarks/thiruppugazh/labels/tools/src/{validate.ts,fromCsv.ts}`. Test `.../tools/test/labels.test.ts`.

- [ ] **Tests:**
  - `csv row converts to C17 label with natural keys`;
  - `unknown song_number fails validation against the imported edition`;
  - `duplicate query within same song family is flagged`;
  - `canonical serialization is stable`: keys are sorted and there is one label per line.
- [ ] **Implement** `pnpm labels:from-csv <csv> --edition <dir>` and `pnpm labels:validate <jsonl>`.
- [ ] **Verify** that the tests pass.
- [ ] **Commit** `feat(labels): CSV import and validation`.

### Task Q.3: Label tooling: double review and Cohen's κ

**Files:** Create `benchmarks/thiruppugazh/labels/tools/src/kappa.ts`. Test `.../test/kappa.test.ts`.

- [ ] **Tests:**
  - `kappa of [[20,5],[10,15]] is 0.4`;
  - `reads verdicts from review.votes`.
- [ ] **Implement** `pnpm labels:kappa --category literary`.
- [ ] **Verify** that the tests pass.
- [ ] **Commit** `feat(labels): inter-annotator agreement`.

### Task Q.4: Label tooling: song-family split and freeze check

**Files:** Create `benchmarks/thiruppugazh/labels/tools/src/{split.ts,freezeCheck.ts}` and `benchmarks/thiruppugazh/labels/tools/test-access-allowlist.txt`. The orchestrator adds the CI step `labels-frozen`.

- [ ] **Tests:**
  - `split keeps every song_family in one split`;
  - `family 6 is always dev`;
  - `about 40% of families go to test`;
  - `meets the C17 dev and test minima`. Seeds are tried in order from 42 up to 141, and the first seed that meets every minimum is used and recorded. If none does, the split fails with the class shortfalls;
  - `reports annotator overlap count`;
  - `freeze check fails when test.jsonl hash differs`;
  - `freeze check fails when a non-allowlisted file references test.jsonl`;
  - `freeze check ignores test code that names test.jsonl`.

  The allowlist is `labels.ts` (the guarded loader), `split.ts` and `freezeCheck.ts`.

  **Scan scope.** The freeze check scans tracked files with the extensions `.ts`, `.tsx`, `.js`, `.rs`, `.sql`, `.sh` and `.py`, under `crates/`, `bindings/`, `examples/`, `benchmarks/`, `sql/` and `scripts/`. It excludes test code (`**/test/**`, `**/tests/**`, `*.test.ts` and `*.spec.ts`), `*.md`, `docs/` and `specs/`. Tests such as T0.4 `labels.test.ts`, Q.2 `labels.test.ts` and T4.5 `runD.test.ts` name `test.jsonl` only to prove the guard refuses it, and the runtime `loadLabels` guard still protects every real read. The test `freeze check ignores test code that names test.jsonl` covers this.
- [ ] **Implement** `pnpm labels:split --seed 42`, which writes `dev.jsonl`, `test.jsonl` and `test.sha256`. Also implement `pnpm labels:freeze-check`.
- [ ] **Verify** that the tests pass.
- [ ] **Commit** `feat(labels): song-family split and freeze check`.

### Q.5 (project owner and orchestrator): import and double review

1. Convert the reader CSVs with `labels:from-csv` against the licensed edition.
2. Two reviewers vote on every label in `review.votes`.
3. κ is reported for each category. A category with κ < 0.6 is re-reviewed before Q.6.

### Q.6 (orchestrator, with owner approval): alias freeze, split and test freeze

1. Run `labels:split`. Commit `dev.jsonl`, `test.jsonl`, the chosen seed and `test.sha256`. CI `labels-frozen` then guards them.
2. Curate aliases only on lines of **dev** song families, using T5.2 once it exists.
3. Before any test run, freeze the approved aliases with `pnpm aliases:freeze --edition <dir>`. It writes `aliases.jsonl` beside the labels and prints the line `alias freeze: <sha256>`. Commit the file and record the line in `changes.md`.

**Sequencing.**

- **Step 1** (split and test freeze) is what "Q.6 done" means in the task index. It completes before T4.5 starts, so no T4.5 tuning ever sees `test.jsonl`.
- **Steps 2 and 3** (dev-only alias curation with T5.2, then the alias freeze in `changes.md`) run after T5.2 in W14 or later. They complete before any `--final` test run. G4 is measured on dev without curated aliases, and G8 measures non-alias test queries.

After the alias freeze, only the project owner may authorize a `--final` run. The authorization is a line `final-run authorization: <id>` in `changes.md`, below the alias freeze it applies to. One frozen split is scored once.

---

## Phase 6 · Native extension

Planned for after G4 = GO. The owner had it built and merged before that decision ([changes.md](changes.md), 23 December 2026).

### Task T6.1: pgrx extension functions

**Files:** Create `crates/pg-tamil/{Cargo.toml,pg_tamil.control,src/lib.rs}`. Test with `#[pg_test]` tests in `src/lib.rs`.

**Interfaces:** The SQL functions are those in the plan §3 API table, plus `tamil_plan_query` and `tamil_rank`. Spans are in 1-based scalar units (C4).

| Function | Volatility |
|---|---|
| `tamil_letters(text)` | `STABLE STRICT PARALLEL SAFE` |
| `tamil_length(text)` | `STABLE STRICT PARALLEL SAFE` |
| `tamil_normalize(text, int)` | `IMMUTABLE STRICT PARALLEL SAFE` |
| `tamil_tokenize(text, int)` | `IMMUTABLE STRICT PARALLEL SAFE`, `SETOF` |
| `tamil_search_keys(text, text, int)` | `IMMUTABLE STRICT PARALLEL SAFE`, returns `jsonb` |
| `tamil_candidates(text, text, int)` | `IMMUTABLE STRICT PARALLEL SAFE`, `SETOF` |
| `tamil_explain_match(text, text, text, int)` | `IMMUTABLE STRICT PARALLEL SAFE`, returns `jsonb` |
| `tamil_plan_query(text query, int version, jsonb stats)` | `IMMUTABLE STRICT PARALLEL SAFE`, returns `jsonb` (C8 `QueryPlan`, native JSON) |
| `tamil_rank(jsonb plan, jsonb candidates)` | `IMMUTABLE STRICT PARALLEL SAFE`, returns `jsonb` (C10 `Ranking`, native JSON) |

The version-1 functions are `IMMUTABLE`, because version 1 never changes. `tamil_letters` and `tamil_length` take no version, so they are `STABLE`.

An unknown version raises `ERROR` with SQLSTATE `22023`. So does every other C12 error: the message starts with the PascalCase code, and `DETAIL` holds the C12 error object as canonical JSON (for example `{"code":"QueryTooLong","scalars":201}`). T6.3's parity adapter rebuilds the WASM error envelope from `DETAIL`. Pin the pgrx version exactly.

- [ ] **Tests:**
  - `tamil_letters('தமிழ்') = '{த,மி,ழ்}'`;
  - `tamil_search_keys(opening line)->>'roman_skeleton' = 'mutaitarupatitirunakai'`;
  - `tamil_plan_query equals the C18 plan example`;
  - `tamil_rank golden 6873`;
  - `version 2 raises 22023`, with `DETAIL` `{"code":"UnknownRulesVersion","version":2}`;
  - `QueryTooLong raises 22023`, with `DETAIL` `{"code":"QueryTooLong","scalars":201}` for a 201-scalar query;
  - `functions are parallel safe`;
  - `volatility matches table`.
- [ ] **Implement**, **verify** with `cargo pgrx test pg17`, and **commit** `feat(pgrx): SQL functions`.

### Task T6.2: PostgreSQL 16/17/18 matrix

- [ ] The orchestrator adds the CI job `pgrx`, with a matrix of `pg16`, `pg17` and `pg18` running `cargo pgrx test`. The implementer fixes any version-specific failures.
- [ ] **Verify** that all three are green. **Commit** `ci(pgrx): version matrix`.

### Task T6.3: pgrx/WASM parity and Run E

- **Ownership exception.** T6.3 (Lane E) holds `crates/parity-gen/**` and `bindings/wasm/scripts/parity.sh` (Lane D), and `benchmarks/thiruppugazh/baselines/src/runE.ts` (Lane C). No Lane C or D task runs in the same wave.
- [ ] Extend `parity-gen` with a `pgrx` adapter. It calls `tamil_normalize`, `tamil_letters`, `tamil_tokenize`, `tamil_search_keys`, `tamil_plan_query` and `tamil_rank` over a local connection, and converts spans to UTF-16. `bindings/wasm/scripts/parity.sh` runs the pgrx adapter only when `PG_TAMIL_PGRX_URL` is set. The orchestrator's `pgrx` CI job sets it; the plain `parity` job does not. With it set, the script must report three identical adapters across every handled parity directory: `unicode`, `keys`, `queries` and `ranking`.
- [ ] Add `runE.ts`. It plans with `tamil_plan_query`, fetches candidates with the same C15 SQL, and ranks with `tamil_rank`, all in PostgreSQL. Run D and Run E against **the same** self-hosted PostgreSQL 17 instance, and report latency, transfer size and result identity.
- [ ] **Verify** that parity is green and that the D and E results are identical. **Commit** `feat(pgrx): parity and run E`.

**Gate G6:** the advisor reviews the parity output and the Run D/E comparison.

---

## Phase 8 · Stable release

### Task T8.1: Upgrade and rollback scripts

**Lane E.** Files: `crates/pg-tamil/**`, `docs/operations.md`.

- [ ] Add `pg_tamil--1.0.0--1.0.1.sql`, a no-op upgrade that proves the upgrade path works.
- [ ] On all three PostgreSQL majors, test `ALTER EXTENSION pg_tamil UPDATE`, then a downgrade by reinstalling 1.0.0.
- [ ] Assert that the version 1 golden outputs are unchanged after the upgrade.
- [ ] Document these deferrals in `docs/operations.md`: dual-write during a rules upgrade, rollback of a partially backfilled version, and the scale experiment beyond 1 million lines.
- [ ] **Commit.**

### Task T8.2: Packaging and Docker example (orchestrator)

- [ ] Build a Docker image based on `postgres:17` with the extension installed.
- [ ] Add `docker/example/compose.yml`, which runs the app, PostgreSQL and PgBouncer.
- [ ] A README quick start must work from a clean clone: `docker compose up` gives the search page at `localhost:3000`.
- [ ] **Commit.**

### Task T8.3: Guides in English and Tamil

**Lane O** (dispatched to an implementer). Files: `docs/en/**`, `docs/ta/**`.

- [ ] Write `docs/en/` and `docs/ta/`. Cover:
  - a quick start;
  - the Neon guide (from T5.3);
  - the SQL function reference (from T6.1);
  - how to contribute linguistic corrections;
  - how to reproduce the benchmarks.
- [ ] A Tamil reader from Q.1 reviews the Tamil guide.
- [ ] **Commit.**

### Task T8.4: Security and licence audit

**Lane O** (dispatched to an implementer). Files: `docs/licences.md`.

- [ ] Run `cargo deny check` (licences and advisories) and `pnpm audit --prod`.
- [ ] Write `docs/licences.md`: a rights matrix covering code, text, commentary, dictionaries and benchmarks.
- [ ] Re-check the input caps, the rate limit, role grants, and that no secret appears in the repository, its history or its reports.
- [ ] The advisor reviews the audit before **G8**.
- [ ] **Commit.**

**Gate G8:**

- install, upgrade, rollback and parity are green on PostgreSQL 16, 17 and 18;
- the held-out test comparison is done once ([how](../docs/gates/G8.md)), with the authorization recorded, and meets the plan §6 release thresholds on unseen, non-alias test queries:
  - exact Hit@1 is 100%;
  - candidate recall is at least 98% for tanglish and for typo;
  - the negative false-confident rate is at most 5%;
  - the D − C Hit@5 paired-bootstrap lower bound is above 0 for tanglish and for typo.

  The research targets (95%, 90% and 85% Hit@5) are reported, not gated. The report records the hashes of the corpus, aliases, rules bundle and code;
- the licence audit is complete;
- the advisor and the project owner sign off.

---

## Self-review record

- **Spec coverage.** Each part of the plan maps to tasks:

  | Plan section | Tasks |
  |---|---|
  | §2 deployment | T2.x, T5.3, T6.x |
  | §3 recognition table | T4.4a plan-table |
  | §3 pipeline | T1.x, T3.x |
  | §4 schema and branches | T0.2, T4.2a |
  | Locale gate | T0.2, T5.3 |
  | §5 write path, concurrency and upgrades | T4.1a–c, T5.3, `docs/neon.md`, T8.1 deferrals |
  | §5 read path and ranking | T4.3, T4.4a |
  | §6 evaluation | T0.4, T4.5, T5.4, Q.1–Q.6 |
  | §7 milestones | phases 0–8 |
  | Checklist | T8.x |

  Phase 7 is deliberately deferred.
- **Type consistency.** Each type is defined once, in T3.4 `plan.rs`, T3.5 `stats.rs` or T3.6 `types.rs`, and is named as in C8–C10 everywhere. The types are `QueryPlan`, `Variant`, `VariantToken`, `Fragment`, `LineKeys`, `ByteSpan`, `Candidate`, `Branch`, `AliasHit`, `AliasMatch`, `Verified`, `RankedLine`, `RankedSong`, `Ranking`, `RankStatus`, `Tier`, `Evidence`, `MatchKind` and `TermStats`. Their wire format is C18.
- **Dependencies.** No task consumes an interface produced by a task it does not depend on, directly or transitively. Some cases to note:
  - T3.4 depends on T3.5 for `TermStats`.
  - T4.3 depends on T3.7 for the WASM file it modifies.
  - T4.1c depends on T4.1b for `editLine`.
  - T4.2a and Q.2 depend on T0.3 for the sample edition.
  - G3 final depends on Q.1 and T4.2b.
- **Review focus.** All five items have named tests, in T3.6, T4.2a, T4.2b, T4.3 and T4.4a.
- **Proportion.** Code blocks hold only test assertions and signatures. Bodies are left to the implementers.

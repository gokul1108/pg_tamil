# Change requests against contracts.md

Append one section per change request, using the format in `orchestration.md` §6. Never edit a change request after it has been applied; add a new one instead.

## CR-0 · Initial freeze

- **Motivation:** First version of the contracts, derived from plan revision 0.2.
- **Diff:** Whole file.
- **Affected tasks:** All.
- **Advisor verdict:** Pending A1.
- **Applied:** —

## CR-1 · A1 round-1 findings

- **Motivation.** The advisor's A1 review (GPT 6.3 Astra, `xhigh`) returned NO-GO with 17 required changes.
- **Diff.** Contracts freeze candidate 2. It changes:
  - C2: re-NFC, bare-ள folds, single pass, punctuation runs, provenance map;
  - C3: explicit inventories and conjunct limits;
  - C4: explicit classes and snake_case;
  - C6: per-token processing, first match wins, Latin kept;
  - C7: single application, with an example of non-idempotence;
  - C8: same-script sandhi, best-first enumeration with a work cap, the full sort key, complete goldens;
  - C10: the `TermStats` API, the `Ranking`, `Branch` and `AliasHit` types, u64 arithmetic, the Levenshtein substring rule, display-span provenance, cross-line songs, suggestions;
  - C11: edition resolution and `UnknownEdition`;
  - C12: `StatsInvalid`;
  - C14: per-edition `term_stats`, `NOLOGIN` roles with enumerated grants, three credentials;
  - C15: full normative SQL with filters before limits;
  - C17: new expectation fields, ranking fixtures, canonical JSON.

  `phases.md` and `orchestration.md` were regenerated to match: task splits, dependencies, waves, the merge rule, and the separation between test authors and reviewers. Plan revision 0.3 amendments A1–A9.
- **Affected tasks.** All. No code exists yet.
- **Advisor verdict.** Pending A1 round 2.
- **Applied.** 12 December 2026, to the specs only.

## CR-2 · A1 round-2 findings

- **Motivation.** The A1 round-2 review (GPT 6.3 Astra, `xhigh`) returned NO-GO with 14 required changes.
- **Diff.** Contracts freeze candidate 3. It changes:
  - C2: group-based NFC provenance, with a reordering example;
  - C4, C6 and C7: native token JSON, `Option` provenance for separators, multi-character provenance;
  - C8: searchable-token eligibility, adjacency, Latin lowercasing, `VariantToken` with `source_tokens`, the exact best-first enumeration, `Fragment.ubiquitous`, `stats_song_count`, all eight capped variants;
  - C10: `rank(plan, candidates)` with no separate stats or support, letter alignment and leftmost-valid rule, merged-token weights, the evidence table and `RareTerm`, highlight merging, the alias tier and `AliasMatch`, the cross-line rules (at least 2 lines, capped, song-only success), `MatchKind`, the song merge;
  - C11: status mapping and `supporting_line_nos`;
  - C12: error code casing and `InvalidInput`;
  - C14: `corpus_stats.rebuilt_at`;
  - C15: full SQL for Branches D and E, parameter construction, branch-skip rules, executor output. D and E were checked on PostgreSQL with sample data;
  - C17: native versus boundary JSON, split minima, negative families;
  - new C18: normative wire examples.

  The oracle now uses the exact C3 inventory, the ASCII consonant check and the adjacency rule, and outputs variant tokens. `phases.md` and `orchestration.md` changed: a dependency fix (T4.1b, then T4.1c, then T4.4a; T0.3 before T4.2a and Q.2; Q.1 before G3 final), the write, backfill and stats-cache protocol, regenerated waves, ownership exceptions, `build(root)` commits, G2 scope, G3 final measured on real candidates, G8 thresholds, the held-out guard in `loadLabels`, the freeze-check scope. Plan amendments A10–A13.
- **Affected tasks.** All. No code exists yet.
- **Advisor verdict.** Pending A1 round 3.
- **Applied.** 12 December 2026, to the specs only.


## CR-3 · Reserved role prefix

- **Motivation.** The A1 round-3 run found that PostgreSQL reserves role names starting with `pg_`, so `CREATE ROLE pg_tamil_reader` fails. That run stopped early when the advisor hit its usage limit.
- **Diff.** C14 and phases.md: the application roles are renamed `tamil_reader` and `tamil_writer`. The C14 migrations (0002 and 0003) were then run on a local PostgreSQL:
  - all statements succeed;
  - the reader can insert into `search_feedback`;
  - the reader gets `permission denied` when it selects from `search_feedback`.
- **Affected tasks.** T0.2, T5.1, T5.3.
- **Advisor verdict.** A1 round 3 (Gemini 4 Neon, standing in as advisor) confirmed the migrations and grants on a local PostgreSQL. Its verdict on the whole package is under CR-4.
- **Applied.** 12 December 2026, to the specs only.

## CR-4 · A1 round-3 findings

- **Motivation.** A1 round 3 ran with Gemini 4 Neon as advisor, because GPT 6.3 Astra had hit its usage limit and the owner asked for the switch. The verdict was **NO-GO**, with 3 critical and 7 important findings. It confirmed every spot-checked golden, including 6873, `[0,55)`/`[0,19)`, the C2 provenance, the T1.x and T3.6 offsets, N = 5 ubiquity, `முத்தை சரவண` = 7000, `palli` 6649, the A10 sums and the statistics values.
- **Diff.**
  1. **Span units at the WASM boundary.** C4 no longer says every JSON span is UTF-16. It adds `span::utf16_to_bytes`. C12 defines what WASM `verify` and `rank` accept on input: `"byte"` or `"utf16"`. Token spans are strict and give `InvalidInput` when bad. Alias spans are never rejected: an unconvertible offset becomes `len + 1`, which C10 then ignores, so WASM and native results stay identical. C18 now lists output conversion only. Phases conventions, T1.3, T3.7, T4.2b, T4.3 and T4.4a are aligned.
  2. **Signatures.** T3.2 and T3.3 now use `Vec<Option<usize>>` and `&[Option<usize>]`, as C6 and C7 do.
  3. **C7 pass semantics.** In steps 2–4, each listed rule is its own pass, run in order. This matches the oracle. New goldens: `aae → e`, `aee → ai`, `paei → pai`. T3.3 has a new test for them.
  4. **Import split.** T0.3's `importEdition` stays source-only and WASM-free. T4.1a adds `importEditionWithKeys(pool, dir)`, extracts `writeSource`, and switches the CLI to the new function.
  5. **Stats wiring.** `loadTermStats` and `invalidateTermStats` move to `lib/db/stats.ts` (T4.1a). `rebuildTermStats` invalidates after it commits. T4.4a only consumes them.
  6. **Ownership.** Lane C excludes `reports/neon-latency.json`, which fixes the W15 clash. Owned paths now include `docs/operations.md` (Lane E), `fixtures/README.md` (Lane T), and `docs/en/**`, `docs/ta/**` and `docs/licences.md` (Lane O). The same-lane wave pairs are listed in full. The doubled `parity.sh` path is fixed.
  7. **G3 final** has one rule everywhere (phases, orchestration, plan): the opening line is in the actual Branch C top 50 **and** `skeleton_distance_bp ≤ 3500`. **Q.6** is split: step 1 (split and test freeze) comes before T4.5, and steps 2–3 (alias curation and freeze) come after T5.2 and before any `--final` run.
  8. **`cross_line_all_ubiquitous_capped`** now uses two distinct fragments on two lines with synthetic ubiquitous stats.
  9. **Oracle C6.** `roman_key` no longer applies C8's searchability filter (`é test → é test`). C6 states that empty transliterations are omitted. C10 deduplication breaks ties by lower `alias_id`, then input order. The C6 (16 rows, 17 inputs) and C7 (13 rows) goldens were re-run against the oracle: 0 mismatches. The C8 plan code is untouched.
  10. **Drift.** Plan A5 now reads `tamil_rank(plan, candidates)` and §Q reads 1,350 queries. The C8 test lists say "nine rows plus the capped example". T6.3 parity covers `tamil_letters`. The Q.4 freeze check excludes test code.
  - **Optional items also applied.**
    - C1: `fuzzy_enabled` counts searchable tokens only.
    - C8: gemination before `க்ஷ`.
    - C10: `saturating_sub` for `sim`.
    - Branch C is skipped when there are no skeleton variants.
    - T8.2 depends on T5.1.
    - T5.1: `page.tsx` is Modify, and song-only hits get rendering and a test.
    - Status headers bumped.
- **Risks noted, no change.** Split-minima headroom under the family-6 pin; Branch D's global limit of 100; Branch C's `DISTINCT ON` choosing by distance before cost; forced-index plan tests. These are watched at Q.6, G4 and T5.3.
- **Affected tasks.** T0.3, T1.3, T3.2, T3.3, T3.4, T3.7, T4.1a, T4.2b, T4.3, T4.4a, T5.1, T6.3, T8.1–T8.4, Q.4, Q.6.
- **Advisor verdict.** A1 round 4 (Gemini 4 Neon) confirmed all 10 items resolved and re-verified the goldens numerically. Its one remaining finding is under CR-5.
- **Applied.** 12 December 2026, to the specs only.

## CR-5 · A1 round-4 finding

- **Motivation.** A1 round 4 (Gemini 4 Neon) gave **NO-GO** with one important finding. CR-4 asked T4.3 for a WASM test and for ranking parity, but T4.3 did not own the WASM test files, and its verify step did not run the WASM suite.
- **Diff.**
  - T4.3's ownership exception and file list now include `bindings/wasm/test/parity.test.ts` (Modify) and `bindings/wasm/test/rank.test.ts` (Create). W9 has no Lane D task, so this causes no conflict.
  - T4.3 Step 4 now also runs `pnpm --filter @pg-tamil/wasm test`.
- **Optional items also applied.**
  - C4: the table row reads "WASM and boundary JSON".
  - T4.1a: also runs the importer tests. Adds the `@pg-tamil/importer/source` subpath, so T4.2a and the `sql` CI job never load WASM.
  - T3.5: lists `song_count`.
  - T5.3: wording matches the Lane C carve-out.
  - T5.1: song-only hits link to the song page with the supporting lines.
  - T6.1: every C12 error raises SQLSTATE 22023, with the error object as JSON in `DETAIL`, for parity.
  - T4.5: CLIs never contain the literal `test.jsonl`.
  - CR-4: the C6 row count is corrected.
- **Affected tasks.** T3.5, T4.1a, T4.2a, T4.3, T4.5, T5.1, T5.3, T6.1.
- **Advisor verdict.** A1 round 5 (Gemini 4 Neon) confirmed the main T4.3 fix. It found two follow-up issues, recorded under CR-6.
- **Applied.** 12 December 2026, to the specs only.

## CR-6 · A1 round-5 findings

- **Motivation.** A1 round 5 (Gemini 4 Neon) gave **NO-GO** with two important findings.
  - The `@pg-tamil/importer/source` subpath added in CR-5 was defined in T4.1a (W9), but T4.2a (W3) and T0.5 (W7) used it first.
  - Adding `fixtures/ranking` to parity in T4.3 implied editing `parity.sh`, which T4.3 did not own.
- **Diff.**
  1. **Importer exports.**
     - T0.3 now adds the `"./source"` export to the importer's `package.json`. That file belongs to Lane B and is created by T0.1.
     - T0.5 and T4.2a import from it directly.
     - T4.1a only adds `"./with-keys"` and leaves `"./source"` untouched. It also runs the `@pg-tamil/sql` tests, and tests in a fresh process that loading `./source` never loads WASM.
  2. **Parity root.** `parity-gen` now takes the fixtures root and processes every subdirectory it has a handler for. Its handlers grow in T2.2, T3.7 and T4.3, but `parity.sh` never lists directories. T3.7 and T4.3 therefore edit only `parity-gen` and `parity.test.ts`, which they already own.
- **Optional items also applied.**
  - Lane B lists `neon-latency.json` directly.
  - T4.3 Step 2 also runs the WASM `rank` test.
  - T6.1 tests check the `DETAIL` JSON for two errors.
  - Status headers bumped to freeze candidate 5.
- **Risks addressed.**
  - T0.1: the `node` CI job now builds WASM first and leaves `@pg-tamil/sql` to the `sql` job.
  - T2.1: `@pg-tamil/wasm` runs the build in `pretest`.
  - The risks carried over from CR-4 still apply.
- **Affected tasks.** T0.3, T0.5, T2.2, T4.1a, T4.2a, T4.3, T6.1.
- **Advisor verdict.** A1 round 6 (Gemini 4 Neon) confirmed both fixes against the wave order and lane ownership. Its CI-wiring findings are under CR-7.
- **Applied.** 12 December 2026, to the specs only.

## CR-7 · A1 round-6 findings

- **Motivation.** A1 round 6 (Gemini 4 Neon) gave **NO-GO** with two important CI-wiring findings.
  - `parity.test.ts` sat inside the default `@pg-tamil/wasm` `test` script, so it would fail in the `node` job and in clean worktrees, where no native parity output exists.
  - The `node` job had no PgBouncer, which the `@pg-tamil/lib` tests use, and the `--release` flags were inconsistent.
- **Diff.**
  1. **Parity scripts (T2.2).** T2.2 now modifies `bindings/wasm/package.json`.
     - `test` runs unit tests only.
     - `test:parity` builds and runs `parity.test.ts`.
     - `parity.sh` runs `parity-gen`, then `test:parity`.
     - Step 1 also checks that `test` passes with no native output present.
  2. **CI (T0.1).**
     - `node` starts `docker/compose.yml` (PostgreSQL on 54317, PgBouncer on 64317) and builds WASM with `--release`.
     - `sql` installs packages first.
     - `wasm` uses `--release`.
- **Optional items also applied.**
  - T2.1 lists `package.json`.
  - T6.1's intro names `tamil_plan_query`.
  - T6.3 runs the pgrx adapter only when `PG_TAMIL_PGRX_URL` is set, which the orchestrator's `pgrx` CI job does. It names the four parity directories.
  - The redundant T5.3 exception row is removed, because Lane B owns `neon-latency.json` directly.
  - T4.1a forbids a runtime package cycle between `lib` and `importer`.
  - Status headers bumped to freeze candidate 6.
- **Orchestrator follow-ups, not spec changes.** Wire WASM into the `e2e` CI job at T2.3, and `docker/compose.yml` at T4.4b.
- **Affected tasks.** T0.1, T2.1, T2.2, T4.1a, T6.1, T6.3.
- **Advisor verdict.** **GO**: A1 round 7, Gemini 4 Neon, `xhigh`. Its two optional items were applied: the Vitest `--exclude` CLI flag, and a readiness check in the `node` job.
- **Applied.** 12 December 2026, to the specs only.

## CR-8 · `roman_skeleton_indexed` provenance for multi-character rewrites

- **Motivation.** T3.3 reported BLOCKED: C7 did not say which ranges `ei → ai` (step 4) and `ntr → nr` (step 6) give their outputs. Two related points were also implicit: how `prov` is indexed, and whether a `None` unit can change the output string.
- **Contract diff (C7, provenance bullets).**
  - New: `prov` has one entry per byte of `roman`; a character's units are those on its bytes; bytes past the end of `prov` count as `None`.
  - New: a rule that matches several characters and emits several gives **every** emitted character the union of all matched characters (as C2 step 4). Positional splits are not used.
  - Changed: a `None` unit contributes nothing to any range but never changes the output string; `roman_skeleton_indexed(roman, prov).0 == roman_skeleton(roman)` for every `prov`.
  - Changed: "every output character has a `Some` source" is now stated as holding for `prov` from `roman_key_indexed`. For any other `prov`, a character with no `Some` source gets the empty range at the previous range's end (0 for the first), and C10 ignores empty ranges in unions.
- **Why the union.** It matches C7's digraph rule and C2 step 4. In C10 the ranges only feed a union over a matched interval that is then widened to whole C4 tokens, so the union reading can only widen a highlight. Because C7 deletes joining spaces (step 1) before it collapses runs (step 5), a union may include units from two neighbouring C4 tokens, and each contributes its display span under C10 (fixture `rank-009`: `[34,77)`). It never moves a highlight to a token the match does not touch.
- **Affected tasks.** T3.3 (implements it). T3.6 and T4.3 consume it unchanged.
- **Advisor verdict.** Deferred to gate G3 under the owner's review rule below.
- **Applied.** 12 December 2026, to the specs.

## CR-9 · T1.4 fixture-review clarifications

- **Motivation.** The T1.4 fixture author asked four questions; the advisor (GPT 6.3 Astra) answered them in its APPROVE review of the fixture set. No golden value or interface changes.
- **Contract diff.**
  - C2 step 6: only the listed scalars are replaced, and only U+0020 is collapsed and trimmed (U+2028 and other `White_Space` scalars are kept).
  - C3 rule 5: "with no consonant before it" becomes "left unconsumed by rules 1–4", with the `கெளௗ` example (U+0BD7 does not block the bare-ள fold).
  - C4: token spans are `to_original_range` of the normalized token range and may overlap.
  - C17: `letters` lists the texts of `Letter` units only; `Other` units, stray marks included, are left out.
  - CR-8 rationale corrected (T4.0 fixture review, same advisor): a provenance union can span two neighbouring tokens.
  - Watch item for T4.3: add a mirror of `rank-039` with the first two fragments' statistics swapped, so an implementation that takes only the first source weight fails.
  - C6 (added from the T3.0 fixture review, same advisor): context examines immediately adjacent expanded units, stray-mark `Other` units included; an initial `ஸ்ரீ` must begin at the token's first scalar. Fixtures `key-101` and `key-102` already encode this.
- **Affected tasks.** T1.2, T1.3, T1.5, T3.2 (consume the clarified wording).
- **Advisor verdict.** The rulings are the advisor's own; the wording is checked at gate G1.
- **Applied.** 13 December 2026, to the specs.

## CR-10 · C17 label `confusable` and `review` shapes

- **Motivation.** The T0.4 harness found that C17 fixes no element shape for `confusable` and no value set for `review.state` or `verdict`. Q.2 (CSV import and validation) needs both.
- **Contract diff (C17).** `confusable` is an array of `{song_number, line_no}`: no accepted line, no duplicates, and metrics ignore it. `review.state` is one of `proposed`, `approved`, `disputed` or `rejected`. `verdict` is `accept` or `reject`. Each reviewer votes once and is never the annotator. Q.3 owns state transitions.
- **Affected tasks.** Q.2 (validates it), Q.3 (transitions), T0.4 (its zod schema may be tightened to match; follow-up for the orchestrator).
- **Advisor verdict.** GPT 6.3 Astra: REJECT as first written. The shapes are sound, but two invariants were missing. Both were applied as the advisor worded them, with one orchestrator addition (`votes` holds at most two entries; adjudication changes `state` only):
  1. Verdicts judge the whole label. A completed double review has exactly two independent verdicts. κ is computed from the original paired verdicts per category, before adjudication or approval filtering.
  2. Evaluation eligibility: only `approved` labels with a completed double review may appear in dev.jsonl or test.jsonl or count toward minima. Q.4 enforces this.
- **Watch items.** For Q.3: use a consistent reviewer pair per category, and define what happens when κ is undefined. For the orchestrator: tighten the harness zod schema to CR-10, keeping working-file validation separate from eligibility. For the report: compare the best accepted rank with the best confusable rank, and do not count empty `confusable` as success.
- The C17 example label is unchanged and stays valid.
- **Applied.** 13 December 2026, to the specs.

## Oracle note · elision join not normalized before romanization (14 December 2026)

- **Found by.** GPT 6.3 Astra, reviewing T3.4.
- **What.** For the query `கு எா`, the elision join gives `கெ` followed by a stray U+0BBE.
  - `keys_oracle.py` reports the joined token as text `கொ` and compact `ko`, but skeleton `ke`. It romanizes the joined text before NFC.
  - C8 says variant token text is "Tamil normalized", and that the skeleton is `roman_skeleton(roman_key(text))`. By the contract the skeleton is `ko`.
- **Ruling.** The contract wins, as the test-author brief (`orchestration.md` §7.3) says. T3.4 C2-normalizes the joined elision token before deriving its keys, and its test `elision_join_is_normalized_before_keys` pins `ko`. No golden value or interface changes, and no fixture covers this case.
- **Follow-up.** The advisor confirms this at G3, together with CR-8. The oracle is frozen and is not edited.

## Owner directive · Review budget (12 December 2026)

The project owner asked for fewer reviews. Until the owner says otherwise, this overrides `orchestration.md` §3 rule 4 and §6–§9 where they differ:

- **One review per task.** A fresh Gemini 4 Neon run reviews each task once.
- **The orchestrator fixes the findings itself** (any size that changes no interface) and re-runs the task's verify commands. No second review round. A finding that changes an interface, or is too large to fix inline, goes back to the implementer, and the orchestrator checks the fix itself.
- **The advisor is called only at gates** (G0–G8) and for the fixture-set reviews (T1.4, T3.0, T4.0). Small clarifying CRs are applied by the orchestrator and checked at the next gate. A CR that changes a golden value or an interface still goes to the advisor.
- **Whole-lane reviews before G1, G3 and G5 stay**, as part of those gates.

## Owner directive · Second reviewer (14 December 2026)

The project owner asked to use GPT 6.3 Astra for review as well as advice. This amends the review-budget directive above:

- **Two independent reviews per task, one round.** A fresh Gemini 4 Neon run and a fresh GPT 6.3 Astra run (`reasoningEffort: high`, role `review`) review each task in parallel, with the same brief. The orchestrator merges their findings, fixes them itself and re-runs verify. There is still no second review round.
- **Whole-lane gate reviews** (G1, G3, G5) also get one run from each model.
- **The advisor stays GPT 6.3 Astra** at gates (`xhigh`) and for fixture-set reviews (`high`). The advisor run is always separate from the Astra review run, and never sees the reviewer's thread.
- **Independence rule kept.** A test author's fixtures are still reviewed only by the advisor.

## Gate A1 · Spec freeze: GO

- **Date.** 12 December 2026.
- **Signed by.** Advisor A1 round 7, run by Gemini 4 Neon at `xhigh`. GPT 6.3 Astra had hit its usage limit during round 3, and the owner asked for the switch.
- **History.**

  | Round | Verdict | Change request |
  |---|---|---|
  | 1 | NO-GO | CR-1 |
  | 2 | NO-GO | CR-2 |
  | 3 | NO-GO | CR-3 and CR-4 |
  | 4 | NO-GO | CR-5 |
  | 5 | NO-GO | CR-6 |
  | 6 | NO-GO | CR-7 |
  | 7 | **GO** | none |

- **Frozen set.** `contracts.md` (freeze candidate 6), `phases.md`, `orchestration.md` and `reference/keys_oracle.py`. From here on, changes go only through a CR (`orchestration.md` §6).
- **Watch items carried forward.**
  - Split-minima headroom with family 6 pinned to dev (Q.6).
  - Branch D's global limit of 100 lines, and Branch C's `DISTINCT ON` choosing by distance before cost (G4).
  - Forced-index plan tests vs. real plans on PostgreSQL 16–18 and Neon (T4.2a and T5.3).
  - pnpm topological order and `pretest` in the `node` job.
  - Wiring `PG_TAMIL_PGRX_URL` into the `pgrx` CI job at T6.3.
  - `e2e` CI wiring at T2.3 and T4.4b.
- **Next.** S0, which commits the specs and needs the owner's approval. Then W0.

## Owner directive · 18 December 2026

From W14 onward, the main session implements the tasks. Use only GPT 6.3 Astra
with high reasoning for advice and independent review, including at gates.
Keep advice and review in separate runs. This supersedes earlier model assignments
and the two-model review directive. Human sign-off and evidence requirements remain.

## CR-11 · Local search stress-test corrections

- **Applied locally** on 18 December 2026. The original full-corpus run missed all 128 joined lyric crossings, accepted eight negative controls and repeatedly prepared 66,809 terms per request.
- **Contract diff.** C6 and C10 allow verification against original Roman word boundaries. C8 admits three additional spelling conventions within the existing per-token and whole-plan limits. C10 specifies guarded typo repair, opening prefix scoring, evidence caps and exact adjacent-line verification. C15 adds the alternate D boundary statement for unspaced input within the existing D budget. C12 applies to explicit immutable WASM statistics snapshots. Stored keys, schema, bundle, verified tiers and public HTTP response shapes stay unchanged.
- **Affected tasks.** T3.0, T3.4, T3.7, T4.0, T4.1a, T4.2a–b, T4.3 and T4.4a–b. Recheck with independent query and ranking fixtures, native/WASM parity, database and API tests, and the separate local benchmark. T4.5 remains subject to its existing gates.
- **Advice.** GPT-6.3 Astra high recommended caching by statistics snapshot, verifying adjacent lyrics with original keys, and requiring corroborating evidence for typos. No formal quality gate decision was requested or recorded.

## CR-12 · Query statistics and corroborated opening matches

- **Applied locally** on 18 December 2026. The second synthetic sample exposed missed openings, ambiguous cross-line terms, and a costly full-statistics reload.
- **Contract diff.** C8 permits a bounded retroflex alternative across words. C10 adds independent prefix verification and score limits, strengthens distant Tamil evidence and specifies per-query statistics. C15 adds an opening supplement within C's limits. The G3 check measures both candidate paths. No stored keys, schema, or API response shapes changed.
- **Affected tasks.** T3.4, T3.7, T4.1a, T4.2a–b, T4.3, T4.4a–b, G3 final and the T5.3 cache description. Recheck native fixtures, parity, SQL, application tests and both local samples.
- **Advice.** GPT-6.3 Astra high recommended a scoped statistics query, literal prefix retrieval, and independent word-level corroboration. The first review requested separate G3 measurements, preservation of exact evidence and protection for adjacent compound matches. Follow-up review covered repeated occurrences, punctuation, minimum repaired length and importing the validated edition snapshot. Formal gate evidence remains pending.

## CR-13 · Full-line Latin evidence

- **Applied locally** on 20 December 2026. In a separate interior-line sample 45 damaged queries reached the correct Branch C line but missed acceptance. Folding adjacent words together can hide evidence at the boundary.
- **Contract diff.** C10 permits a bounded comparison of all Roman words in order with at least two independently exact words. This uses the same candidate, variant, distance and confidence caps. No changes to retrieval limits, stored keys or public types.
- **Affected tasks.** T4.3 and T4.4a–b. Check the bounded distance against an independent reference, run negative and coverage tests, verify WASM parity and repeat the benchmark on a second set of interior lines. These are local experiments with generated queries.

## CR-14 · Word verification and candidate query latency

- **Applied locally** on 21 December 2026. The 14 prior misses involved 13 retrieved target lines and one missing mixed prefix. The local 16-client warm p95 had increased after CR-12.
- **Contract diff.** C10 adds source-confirmed spelling repairs and independent literal evidence. C15 allows two parallel KNN batches with a single global merge, selects winners before payload lookup, and uses separate compact and skeleton scans for D. No schema, public API, persisted key or confidence threshold change.
- **Affected tasks.** T4.2a–b, T4.3, T4.4a–b and G3 retrieval. Recheck ordered candidates, repeated-fragment eligibility, native/WASM parity, local stress tests and negative controls.
- **Review.** GPT-6.3 Astra high recommended retaining exact openings and bounded word-level confirmation. Review identified the need to count distinct fragment indices, preserve the original Roman segmentation and measure shared anchors by matched query length. These checks are covered by regression tests. This change does not decide a formal gate.

## Implementation notes · T4.5 and T5.4 (22 December 2026)

The owner asked for the code of both tasks before their data inputs exist, and to stop at G4. Phase 6 stays closed. No contract changes.

- **Run D.** `searchDetailed` resolves its edition and pool from the environment. It now delegates to `searchEdition(query, { pool, id, edition })`, which Run D calls directly on a disposable database. Both use the same search code. `runD` therefore takes `(pool, editionId, editionCode)`.
- **CLI location.** The report itself is in `harness/src/fullReport.ts` as specified. The `bench:report` command is in `baselines/src/fullReport.ts`, because the harness cannot depend on the runs without a package cycle.
- **Extra arguments.** Both commands need `--edition <dir>`. `bench:compare` also needs `--out <new.md>`. Neither overwrites a report.
- **Too little evidence.** A G4 criterion is "Not met" when its class has fewer unseen labels than the C17 minimum. Only labels the metric can measure count. The opening-line criterion takes the G3 reader CSV through `--g3`, needs the G3 minimum of 10 spellings from 5 readers, and checks that each one puts song 6, line 1 itself first.
- **Cross-line queries.** They are correct when the song is right and its supporting lines include every expected line (plan §6). Song Hit@5 is still shown.
- **Final runs are refused for now.** Reports run on a fresh import, which has no approved aliases. G8 must score with the frozen aliases, because an alias can turn a correct abstention into a confident wrong answer. Even an authorized `--split test --final` therefore stops before scoring. Before G8, add: a frozen alias file that is checked and loaded, the G8 thresholds, the research targets, and the corpus, alias, bundle and code hashes in one report from one run.
- **Review.** One GPT-6.3 Astra high run returned CHANGES with eight important findings and one minor. The main session fixed six. The two G8 findings are covered by the refusal above. The minor one is deferred: a parse error on the operator's own terminal can quote part of a malformed label.

## Implementation notes · Phase 6 (22 December 2026)

**Order of work.** G4 is still open. After hearing that nothing was left to build before it, the owner said "go ahead with the next stages" (22 December 2026). The main session read this as approval to build phase 6 ahead of the gate. The work is on the branch `phase6/native-extension` and is not merged. This does not decide G4, and a NO-GO there means the branch is not merged.

The plan and T6.1 leave some behaviour open. These are the choices made:

- **`tamil_length`** counts C3 units. Each Tamil letter counts once, and so does every other character, including spaces and stray marks. Without Tamil it equals `length()`.
- **`tamil_letters` and `tamil_length`** do not normalize, as in C3 and the WASM adapter.
- **`tamil_candidates`** returns the C8 whole-query variants as readable text, not as encoded keys. It merges both C8 lists, because the skeleton list drops variants that differ only in a doubled consonant. The compact list of a mixed query holds only its Tamil words, so the other words are put back from the query.
- **`tamil_explain_match`** plans with empty statistics and ranks the one line with `rank`, as if search had retrieved it. It does not say whether search would retrieve the line, because C15 retrieval depends on the other lines. It uses a line number other than 1, so the score leaves out the C10 bonus for opening lines. It covers neither aliases nor matches across two lines. `penalties` names the variant whose cost is in the score. `skeleton_distance_bp` is `null` when a verified repair set the score, because a repair is not charged for distance. Its spans carry `"unit": "char"`: 1-based characters with an exclusive end, as C4 defines for SQL.
- **Trigram distance.** Branch C scores depend on the `pg_trgm` word distance. The extension must not depend on `pg_trgm` or on the caller's `search_path`, so `crates/pg-tamil/src/trgm.rs` ports that calculation. A test compares it with the real `pg_trgm` for every pair of fixture skeletons on each major.
- **`InvalidInput`.** Values that SQL typing lets through raise it with SQLSTATE 22023, as in the WASM adapter: a negative version, a profile other than `literature`, and `jsonb` that has the wrong shape, an unsafe integer, or a number or depth that Rust cannot read.
- **Limits.** Any caller can pass any `jsonb`, so `tamil_rank` rejects a plan or candidate larger than C1 and C8 allow, and more than 2,500 candidates, which is the sum of the C15 budgets. A `jsonb` argument may hold 64 MiB, a statistics term 512 bytes, and text for the functions without a C1 limit 1 MiB. Ranking and building statistics check for cancellation in every loop, through hidden `*_polled` functions in `tamil-search`. The hooks cannot change a result.
- **pgrx 0.19.5.** pgrx 0.20 needs Rust 1.99.1 and the workspace pins 1.98.1.
- **Own workspace.** `crates/pg-tamil` has its own lockfile, so `cargo test --workspace` does not need PostgreSQL headers. `scripts/pgrx.sh` runs it in the image that CI uses.
- **Run E.** "All in PostgreSQL" covers planning, the C15 queries and ranking. The application still sends the C15 statements and passes the candidates to `tamil_rank`, because their orchestration is TypeScript that a server-side copy would have to duplicate. `searchEdition` takes an optional engine, so Runs D and E share all other code and the comparison covers the full response.
- **Ports.** `docker/compose.yml` now publishes its databases on 127.0.0.1 only.

**Review.** GPT 6.3 Astra (high) reviewed phase 6 once and asked for changes: seven important and five minor. All twelve are fixed, each with a test where a test can show it. There was no second round.

- CI built the wrong image stage.
- Valid plans with long whitespace around the query were refused.
- `tamil_explain_match` could give another score than search, and could name a variant that did not set the score.
- `jsonb` that Rust cannot read raised an internal error, records given as arrays were accepted, and IDs were not checked.
- Some work had no upper bound or could not be cancelled.
- Run E did not check spans or the timed answers. The parity adapter did not check that `DETAIL` is canonical.
- `tamil_candidates` left out some variants of mixed queries, and G6 lacked the details needed to repeat its rehearsal.

## Implementation notes · Phase 8 (22 December 2026)

Built on `phase6/native-extension` with the same standing as phase 6: not merged, and G8 stays open.

- **Sample edition.** The T0.3 table marked line 2 of song 6 as synthetic. It is a genuine line, so the fixture, the table and the test now say so. The sample still holds two real lines of one song, which is the limit until H0. No search output changed.
- **Ported code.** `trgm.rs` ports part of `pg_trgm`, so [NOTICE](../NOTICE) now carries the PostgreSQL notice.
- **Example.** `docker/example` runs the app from source with `docker compose`. Only the app's port is published, on 127.0.0.1. The app gets the reader connection, its image holds no password file, and its network reaches only PgBouncer.
- **Guides.** The Tamil guide is a draft until a Tamil reader from Q.1 has reviewed it.
- **Audit.** [docs/licences.md](../docs/licences.md) is complete for code and dependencies. The rows on lyric text and reader spellings wait for the owner (H0, Q.1). CI runs `cargo deny` on both lockfiles.

**Review.** GPT 6.3 Astra (high) reviewed phase 8 once and asked for changes: seven important and eight minor. All fifteen are fixed. There was no second round.

- The example's app image contained the compose file with the owner password, and the app could reach PostgreSQL directly.
- An import that stopped before its statistics were built was never completed by the example's setup.
- The upgrade test compared only with the current Rust code. It now checks Rust against the hand-derived fixtures first, and fixed answers for the three functions without parity fixtures.
- The operations guide mixed up rolling back SQL objects and rolling back the library. Going back to an older library is still untested, because there is no earlier release.
- An unknown profile was repeated in the error whatever its size. While fixing this we found the same with JSON names, so all messages are now cut at 300 bytes.
- The guides and the audit had wrong or too broad statements on `NULL`, volatility, limits, Neon approval, benchmark reports and rate limits.

## Implementation notes · Thirukkural benchmark (22 December 2026)

The owner asked for a benchmark on Project Madurai's Thirukkural. It is an extra check in [benchmarks/thirukkural](../benchmarks/thirukkural/README.md) and decides no gate.

- **Text.** The limit of two real lines per song protects the Thiruppugazh edition until H0. It does not apply here, because the texts are published for distribution. Project Madurai asks to be contacted before online distribution, which is still open.
- **Labels.** A script builds the queries, so every label stays `proposed` with no votes. They never enter `benchmarks/thiruppugazh/labels`, and the evaluation loader would refuse them.
- **Finding.** A whole kural in Tanglish was answered in 153 of 200 cases. In the other 47 the right kural was among the candidates and there was no confident answer. CR-15 fixes this.
- **CI** now also runs on pushes to `phase6/**`.

**Review.** GPT 6.3 Astra (high) reviewed the benchmark once and asked for changes: four important and five minor. All nine are fixed. There was no second round. The figures above come from the run after the fixes.

- Some Tanglish lines break at another word than the searched edition, so their labels were wrong. They are now left out by a check that does not use pg_tamil.
- The list of misses called a right kural with another line an unrelated one.
- The follow-up figures and the extension check came from scripts that were not in the repository. The command now produces them.
- The Nālaṭiyār lines were an edited extract without credit. The unchanged page is now included and credited, and the audit row is open.

## CR-15 · Misspelled Latin queries across two lines

- **Requested by the owner** on 22 December 2026, after the Thirukkural benchmark. A Latin query that runs from one line into the next was accepted only if every word matched exactly. One different spelling, or one word of fewer than three letters, rejected it.
- **Contract diff.** C10 adds the *approximate crossing*. It uses lines that were already fetched, needs evidence on both of two consecutive lines, and scores 5699 to 5999, always below an exact crossing. No change to C15, schema, stored keys, rules bundle, thresholds or response shapes. Queries with a Tamil word are not affected.
- **Affected tasks.** T4.3 (ranking), T6.1 and T6.3 (the extension uses the same core). Fixtures `rank-047` to `rank-051` are computed by hand from the contract.
- **Result.** Round 3 of the [Thirukkural benchmark](../benchmarks/thirukkural/README.md) compares before and after on new queries: whole kurals in Tanglish 87.0% to 100%, with two typing mistakes 6.0% to 98.0%. 800 queries without a right answer got the same single wrong answer before and after. Anyone can repeat the figures for the new version with `pnpm bench:kural --round 3 --out <new.md>`. The figures for the old version need the code of commit `a74919e`.
- These are generated queries. They do not count for G4.

**Review.** GPT 6.3 Astra (high) reviewed CR-15 once and asked for changes: four important and five minor. There was no second round.

- *Common words.* One short or misspelled word was enough to avoid the ubiquitous cap. Each line now needs an exact word of at least four letters that is not ubiquitous.
- *One line is enough.* A song could get a crossing although one of its lines matched the whole query, for example a refrain or `sing along sing along`. The pair must now score higher than any single line of the song.
- *Unrelated halves.* The first line of kural 1 with the second line of kural 1103 can still count as kural 1. Two stricter rules were measured on the development half of new cases. Requiring two exact words on each line lost 122 of 610 right kurals and 114 of 952 right songs to avoid one of 2 wrong answers. Counting inexact words at three quarters in the 60% rule lost 12 and 8 and avoided none. So the limits stay, and the benchmark now has a set of mixed kurals.
- *Claims.* This section said that the figures below could be repeated with round 2, and the benchmark said that nobody had tuned for its text. Both were wrong.
- *Minor.* A line of another revision between the two lines no longer hides the pair. Skeletons that are not ASCII are refused. The extension checks for cancellation at every word. The warm-up count, the number of aligned lines and the description of neighbouring lines are corrected.

**Exploratory figures.** They come from temporary scripts that are not in the repository, so they cannot be repeated from it. The song cases use the private corpus. "Kept apart" means not looked at until the final rule was chosen.

| Generated cases | Before | After |
|---|---:|---:|
| Whole kurals with two typing mistakes, right kural first, kept apart | 47 / 645 | 616 / 645 |
| Two lines in a row of the 1,338 songs, two mistakes, right song first, kept apart | 90 / 1,000 | 963 / 1,000 |
| One line each of two kurals, answered as one kural, kept apart | 0 / 1,500 | 1 / 1,500 |
| One line each of two songs, answered as one passage, kept apart | 0 / 1,500 | 0 / 1,500 |
| Random English words, any confident answer, kept apart | 0 / 1,000 | 0 / 1,000 |
| Couplets of another work, any confident answer | 0 / 5,939 | 0 / 5,939 |
| The 16,521 cases of the 21 December song benchmark that lost first place | | 0 |

Of the 16,521 song cases 16,516 gave an identical answer, and the other 5 kept their rank.

## Update · Phases 6 and 8 merged (23 December 2026)

The owner merged `phase6/native-extension` into `main` ([PR #1](https://github.com/gokul1108/pg_tamil/pull/1), merge commit `2352d62`). This replaces the statements in the phase 6 and phase 8 notes above that the branch is not merged and that a NO-GO at G4 keeps it out. G4, G6 and G8 are still open. After a NO-GO at G4, the owner also decides whether to revert phase 6.

## CR-16 · The final run on the held-out split

- **Requested by the owner** on 23 December 2026. Until now every final run was refused, because reports ran without the approved aliases (notes on T4.5 and T5.4). [G8](../docs/gates/G8.md) describes the procedure.
- **One command.** Only `bench:report --split test --final` scores the held-out split. `bench:compare` and `bench:native` never open it. T4.5 had given `bench:compare` the same right, which would have allowed two runs with two reports. `bench:baselines` takes any label file, and the working file still marks held-out labels as dev after the split. Once the split is frozen, it accepts only labels of dev song families.
- **Contract diff.** C17 adds `aliases.jsonl`, limits label IDs to codes, and defines `alias_served` for the final run. No change to the schema, the API, stored keys or ranking.
- **Alias freeze.** Q.6 asked for the `line_aliases` IDs and hashes in this file. A disposable database gives new IDs, so the aliases are now a committed file that names lines by song and line number, and this file records only its SHA-256. The file keeps the original IDs and their order. It leaves out `provenance`, which is free text about people and stays in the application database. An approved alias that production cannot find, for example without search keys, is refused.
- **Checked before the held-out file is opened:** the authorization stands below the last `alias freeze` line, the aliases match that line and are on dev songs only, the checkout has no uncommitted or untracked files, and these labels have not been scored.
- **Checked before the first query is scored:** the held-out bytes match `test.sha256` before they are parsed, and no song family is in both splits.
- **Once.** A record in `reports/` is created before scoring and blocks every later run on the same frozen split, whatever the authorization. It is removed only when scoring itself fails, which shows no result.
- **Unseen queries.** The split is frozen before aliases are curated, so the labels cannot say which queries an alias serves. The final run decides it from the frozen aliases, not from the answers.
- **Compiled core.** The WASM file is not in git. `bench:report` now rebuilds it first, and every report records its SHA-256.
- **G4.** An exact label without an accepted line no longer counts as a miss. It already did not count toward the minimum.
- **Affected tasks.** T0.5, T4.5, T5.4, Q.2, Q.4 and Q.6 step 3.

**Review.** GPT 6.3 Astra (high) reviewed CR-16 once and asked for changes: ten important and six minor. All sixteen are fixed, each with a test where a test can show it. There was no second round.

- One authorization could score twice, in two overlapping runs or after an interrupted one, and a second authorization allowed a second run.
- `bench:baselines` could score held-out queries and print them.
- The labels were read once for scoring and once for their hash. A broken line was quoted in the error.
- Splits that share a song family were accepted.
- The export took aliases that production cannot find, and the claim that no alias serves the measured queries was not checked.
- The compiled core was hashed after scoring, and an untracked migration would have run unnoticed.
- Older reports could not be read, `aliases:freeze` needed a build that the guide did not mention, IDs could contain a query, and two documents still described the old order of phase 6.

## CR-17 · Common words in small editions

- **Origin.** GPT 6.3 Astra reviewed the project on 25 December 2026, at the owner's request. The owner then asked for its suggestions to be built.
- **Problem.** A word in more than 20% of the songs counted as ubiquitous, whatever the size of the edition. In an edition of one to four songs that is every word, so no search was ever confident: an exact line scored 4999. With five to ten songs, up to 8.7% of exact single words from the Thirukkural were refused.
- **Contract diff.** C1 and C10. A word is ubiquitous only if it is in at least five songs **and** in more than 20% of them. With fewer than five songs every word has weight 10000, and `RareTerm` is not given as evidence. Nothing changes from 25 songs on. No change to the schema, stored keys, rules bundle, thresholds or response shapes.
- **Why no new rules version.** The keys do not change, and nothing has been released. Only ranking in editions of fewer than 25 songs differs.
- **Affected tasks.** T4.3, T6.1 and T6.3. Fixtures `qry-050` and `qry-051` moved to sizes where the 20% rule decides, and `qry-053` and `qry-054` are new. All were computed by hand.
- **Result.** On parts of the Thirukkural with one to four kurals, exact lines went from never found to always found. With five to ten, no exact single word is refused.

## CR-18 · An edit and its statistics are saved together

- **Origin.** The same review.
- **Problem.** Editing a line, or importing an edition, saved the songs first and rebuilt the word statistics afterwards. If the second step failed, the caller got an error although the change was saved, and search went on with old statistics.
- **Change.** Both now happen in one transaction, so a failure undoes everything. The cache is cleared after the commit. The backfill still rebuilds statistics at its end, and running it again repairs a failed one. No contract change.
- **Affected tasks.** T4.1a and T4.1b.

## CR-19 · Baselines that can find a whole couplet

- **Origin.** The same review.
- **Problem.** Runs A to C searched single lines only. A query with a whole kural therefore had no fair baseline: the README showed 51.5% for transliteration next to 100% for pg_tamil.
- **Change.** Runs A to C also search each pair of neighbouring lines, joined. A pair answers for its song only, and only if it scores higher than the song's best line. The indexes of run C stay separate, so results for single lines do not change.
- **Affected task.** T0.5.
- **Result.** [Round 3, run again](../benchmarks/thirukkural/reports/2026-12-25-round-3.md): transliteration finds 97.0% of whole kurals in Tanglish (51.5% before), and 88.0% with two mistakes (29.5%). It also answers 43.5% of mixed kurals wrongly (41.0%). The figures of pg_tamil are the same as before.
- Older reports keep their figures. The [benchmark page](../benchmarks/thirukkural/README.md) says how they differ.

## Update · Search in SQL, reader study and feedback notice (25 December 2026)

- **Run S.** [examples/sql/search.sql](../examples/sql/search.sql) does the whole search in SQL. It gave the application's answer for every fixture query and for all 3,000 queries of round 3. It leaves out aliases, the opening supplement of CR-12, and the branch for one word across two lines. CI compares it with run D on all three majors.
- **Experimental JSON.** The guides now say that the JSON of `tamil_plan_query` and `tamil_rank` can change before the first release. Whether its song fields and byte positions become permanent is still for the owner to decide.
- **Reader study.** A form with consent, a scorer and a procedure are ready. No answers have been collected. The study does not replace Q.1 or G4.
- **Feedback.** The search page says what the two buttons save. The operations guide covers retention and access logs.

**Review of CR-17 to CR-19 and this update.** GPT 6.3 Astra (high) reviewed the branch once, on 25 December 2026, and asked for changes: eight important and four minor. There was no second round. Eleven are fixed, each with a test where a test can show it.

- *Ranking fixtures.* `rank-017`, `rank-021` and `rank-035` still used song counts that CR-17 no longer calls common. They have new counts, weights and calculations, with the same expected answers. A new test derives every weight in the fixtures from a song count. It also found `rank-050`, whose plan did not have the 100 songs that its note names.
- *SQL example.* A passage number above 2^53 - 1 made unrelated searches fail, so the table refuses it. A temporary table of the same name, or another `search_path`, changed the result. The functions are now tied to their tables when they are created.
- *Reader study.* The scorer refuses copies of a file, impossible dates, too many answers, and queries without a word, and it names the file and row. `study:freeze` records the answers and the commit before `study:score` runs once. The form keeps the answers over a reload, says that closing the page deletes them, and carries the text of Project Madurai's header page. Sending it still needs their permission.
- *Baselines.* A pair of lines could win over an equally good single line that was not among the first 100. The comparison now covers every line of the song.
- *Claims.* The README said that times are the same in SQL and in the app. Only answers and scores are. `pnpm bench:sql-scale` repeats the times for 100,000 lines. The rights audit said that no report quotes a line of verse.
- *Text from readers.* A security check of the commit found that a query could add Markdown to the report. It is now escaped. Astra reported the same.

**Not changed.** Astra saw `பள்ளி` find `பல்லி` in an edition of four songs and called it a regression of CR-17. The same search gives the same near match with 30 or 300 songs, and did so before CR-17: a line with the word itself comes first, and otherwise the near match is shown. CR-17 only made small editions behave like large ones. The guide said that the two words must stay apart, which was wrong, and now says what happens.

**Verses of the reader form (25 December 2026).** The owner said that Project Madurai is not maintained at present and chose another source for the form. Its verses now come from [tk120404/thirukkural](https://github.com/tk120404/thirukkural), under Apache-2.0, and the form carries that licence. This replaces the header page and the permission named in the review above.

- The form shows 1,260 kurals. Both Tamil copies must agree on every letter and match the words of the romanised lines. Two kurals with the same misprint in both copies, 434 and 651, are left out.
- The copies are not independent: they share misprints. The [benchmark page](../benchmarks/thirukkural/README.md#sources) and the [rights audit](../docs/licences.md) say so.
- The benchmark still searches Project Madurai's text. No search result and no figure changes.
- Not reviewed separately. Astra reviews the study after its answers are frozen and scored.

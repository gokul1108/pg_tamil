# Thiruppugazh label tools

Run from the repository root with Node 24 and pnpm 10. Save the reader CSV as
`readers.csv`. Use `--silent` when redirecting to keep pnpm's script banner out
of the JSONL.

```sh
pnpm --silent labels:from-csv readers.csv --edition fixtures/editions/sample > working.jsonl
pnpm labels:validate working.jsonl --edition fixtures/editions/sample
```

Import requires an edition directory containing the C16 manifest and song files.
Both commands require `--edition <dir>`; there is no default, so real labels are
never checked against the synthetic sample edition. Both check the edition code, revision
and natural keys against the manifest without connecting to PostgreSQL.

## Reader CSV

Use UTF-8 with the Q.1 header in this order. An optional sixth column named
`id` can supply stable label IDs of ASCII letters, digits, `.`, `_` or `-`. Reports print
the ID, so it must not be the query. Quote fields containing commas, quotes or
newlines and double any quote inside a quoted field.

```csv
query,intended_song_number,intended_line_no,category,annotator
muthai tharu pathi,6,1,tanglish,r03
"unknown, query",,,negative,r02
பள்ளி,S2,1|2,cross_line,r04
```

- The query is preserved exactly. Repeated queries within a song family and
  repeated IDs fail validation. An omitted or empty ID becomes `q0001`,
  `q0002`, etc. in record order. When combining submissions, assign distinct
  IDs or combine the CSVs under one header before importing.
- Use a song number as written in the edition and one or more positive line
  numbers separated by `|`. The song number becomes the song family.
- For `exact`, `partial`, `spacing`, `tanglish`, `typo`, `literary` and
  `ambiguous`, each line becomes an `accept` entry with empty `spans`.
  For `cross_line`, the numbers become `accept_song.supporting_lines` and
  `accept` is empty. For `negative`, leave both intended fields empty.
  The family becomes `neg-<id>` and `accept` is empty.
- Supply the reader ID in `annotator`. New proposals start in `dev` pending
  the Q.4 split, with `review.state` set to `proposed`, no votes, no
  confusable lines and `alias_served` set to false.

The importer validates the full batch before emitting one compact JSON object
per line on stdout. Object keys are sorted recursively. Record and array order
are preserved. Both commands report errors on stderr and exit nonzero on failure.

## Review and evaluation

State transitions (C17, CR-10; applied during Q.5):

- 0 or 1 votes: `proposed`.
- `accept` + `accept`: `approved`.
- `reject` + `reject`: `rejected`.
- `accept` + `reject`: `disputed`. Adjudication moves a disputed label to
  `approved` or `rejected` and never changes its `votes`, so κ always uses the
  original paired verdicts.

Working files may contain proposed, approved, disputed or rejected labels.
Each label allows at most two votes from distinct reviewers other than its
annotator. Each verdict accepts or rejects the entire proposal. Adjudication
changes the state and preserves the original votes. Confusable lines must be
unique, present in the edition and outside the accepted and supporting lines.

Only approved labels with two votes are eligible for `dev.jsonl` or `test.jsonl`
(case-insensitive, including symlink targets). Family `6` always stays in dev.
Validation uses the harness loader. Reading a held-out file or a label with
`split` set to `test` requires `PG_TAMIL_FINAL_AUTH` matching a recorded
final-run authorization in `specs/changes.md`. Keep proposals in a working file.

## Inter-annotator agreement (Cohen's κ)

```sh
pnpm --silent labels:kappa working.jsonl --category literary
```

The command prints one JSON report for the category. It reads the file through
the harness loader, so the schema and the held-out guard apply exactly as for
validation, and working files may hold any review state.

- **Which labels count.** Every label in the category with exactly two votes,
  whatever its `review.state`. κ measures the original paired verdicts before
  adjudication or approval filtering (C17, CR-10), and adjudication changes only
  the state, so approved, disputed and rejected labels count the same as
  proposed ones. Labels with zero or one vote are left out of the table and
  listed under `excluded` with their vote count. `labels` is the number counted.
- **Table.** `table[row][column]` counts labels by verdict, with index 0 for
  `accept` and 1 for `reject` (the order is echoed in `verdicts`). Rows are the
  verdicts of the pair's reviewer with the lower ID (JavaScript string order),
  and columns those of the higher ID. The order of the votes inside a label does
  not matter.
- **Reviewer pairs.** Each distinct reviewer pair gets its own table and κ
  under `pairs`. When the category has exactly one pair, the top-level
  `reviewers`, `table` and `kappa` are that pair's. When it has more than one,
  they are `null` and `undefined_reason` says how many pairs there are.
  Cohen's κ assumes the same two raters judged every item. Pooling different
  pairs into one table would mix each reviewer's bias into the chance term,
  and which reviewer lands in the row would depend only on how IDs sort, so a
  pooled number would not be a Cohen's κ. Q.5 should therefore keep one pair
  per category; if it cannot, it applies the κ < 0.6 re-review rule to each
  pair that reviewed the category.
- **Undefined κ.** `kappa` is `null` and `undefined_reason` explains why when
  κ = (pₒ − pₑ) / (1 − pₑ) has a zero denominator: no label in the category
  has two votes, or every verdict is the same (`accept` or `reject`), so chance
  agreement pₑ is 1. Complete disagreement is always defined, with κ in [−1, 0];
  balanced complete disagreement gives κ = −1.

κ is computed as (n·agree − Σ rowᵢ·colᵢ) / (n² − Σ rowᵢ·colᵢ) in integers,
so only the final division rounds. The shared contract rules allow evaluation
statistics such as κ to be floats.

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
`id` can supply stable label IDs. Quote fields containing commas, quotes or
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

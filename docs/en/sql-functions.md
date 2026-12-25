# SQL functions

[தமிழ்](../ta/sql-functions.md) · **English** · [Guide](README.md)

The `pg_tamil` extension for PostgreSQL 16, 17 and 18. To install it, see [Operations](../operations.md).

- `version` is the rules version. The only one is `1`. Its keys, letters and tokens never change, so you can store and index them. Scores can still change until the first release.
- `profile` is always `'literature'`.
- With a `NULL` argument, `tamil_tokenize` and `tamil_candidates` return no rows. The others return `NULL`.
- The functions that take a `version` are `IMMUTABLE`, so they work in indexes and generated columns. `tamil_rank` is too. `tamil_letters` and `tamil_length` are `STABLE` and do not. All are `PARALLEL SAFE`.
- Positions count characters from 1, and the end is exclusive: `substr(text, start, end - start)` returns the part.

## Text

### `tamil_letters(input text) → text[]`

The Tamil letters (எழுத்து). Everything else is left out.

### `tamil_length(input text) → integer`

Counts each Tamil letter once, and every other character once, spaces included.

```sql
SELECT tamil_letters('தமிழ்'), tamil_length('தமிழ்'), length('தமிழ்');
--  {த,மி,ழ்} | 3 | 5
```

These two do not normalize. If the text may hold decomposed vowel signs, pass it through `tamil_normalize` first.

### `tamil_normalize(input text, version integer) → text`

Puts equivalent spellings of the same text into one form.

```sql
SELECT tamil_normalize('ஶிவ  சிவ', 1);
--  ஸிவ சிவ
```

### `tamil_tokenize(input text, version integer) → table (token, script, start_char, end_char)`

```sql
SELECT * FROM tamil_tokenize('முருகன் temple 12', 1);
--  முருகன் | tamil |  1 |  8
--  temple | latin |  9 | 15
--  12     | digit | 16 | 18
```

## Search

### `tamil_search_keys(line text, profile text, version integer) → jsonb`

The four keys that search stores for a line of up to 4,096 bytes.

```sql
SELECT tamil_search_keys('முத்தைத்தரு பத்தித் திருநகை', 'literature', 1) ->> 'roman_skeleton';
--  mutaitarupatitirunakai
```

(PostgreSQL 18 needs the word `STORED` below.) Two spellings with the same `roman_skeleton` sound alike to the search. A generated column with an index makes a simple search of your own:

```sql
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE TABLE lines (
  id bigint PRIMARY KEY,
  line text NOT NULL,
  skeleton text GENERATED ALWAYS AS
    (tamil_search_keys(line, 'literature', 1) ->> 'roman_skeleton') STORED
);
CREATE INDEX ON lines USING gin (skeleton gin_trgm_ops);
```

### `tamil_candidates(query text, profile text, version integer) → table (variant, kind, cost)`

The readings of a query that search tries, cheapest first.

```sql
SELECT * FROM tamil_candidates('aththikku irai', 'literature', 1);
--  aththikku irai | literal  |   0
--  aththikku ire  | spelling | 300
--  aththikk irai  | elision  | 400
```

### `tamil_explain_match(line text, query text, profile text, version integer) → jsonb`

Why a line matches a query, or that it does not.

```sql
SELECT tamil_explain_match('முத்தைத்தரு பத்தித் திருநகை', 'muthai tharu pathi', 'literature', 1);
```

| Field | Meaning |
|---|---|
| `matched` | Whether there is any match |
| `accepted` | Whether the score reaches `accept_threshold`. If not, search can at most show the line as a suggestion |
| `accept_threshold` | The score needed: 5000, or 6500 for a very short query |
| `tier` | `exact_original`, `exact_normalized`, `compact`, `sandhi_rule` or `approximate`, best first |
| `match_kind` | `literal`, `compact`, `sandhi` or `transliteration` |
| `score` | 0 to 10000 |
| `spans` | The matching parts of the line |
| `evidence` | What supports the match |
| `penalties` | For an approximate match, the reading used, its cost, and the distance (`skeleton_distance_bp`, 0 to 10000). The distance is `null` when a repair was verified letter by letter |

Without a match, `tier`, `match_kind`, `score` and `penalties` are `null`.

The function looks at one line alone. It does not know how common a word is in your songs, whether another line is better, or whether the line opens its song, so the score in the app can differ. It does not cover approved aliases or matches across two lines.

### `tamil_plan_query(query text, version integer, stats jsonb) → jsonb`
### `tamil_rank(plan jsonb, candidates jsonb) → jsonb`

The two steps of the search engine, for people who build their own retrieval. [This complete search](../../examples/sql/README.md) uses both, so start from it.

**Their JSON is experimental.** Its fields can still change before the first release. The format is the native JSON of the [contracts](../../specs/contracts.md) (C8, C10, and the examples in C18). Positions in it are bytes, counted from 0.

- `stats` is `{"song_count": N, "terms": [["word", songs with it], …]}`. Without statistics use `{"song_count": 0, "terms": []}`. A word may have up to 512 bytes.
- `tamil_rank` takes up to 2,500 candidates. A `jsonb` argument may hold up to 64 MiB.

## Errors

Errors that the extension raises itself have SQLSTATE `22023`. The message starts with a code, and `DETAIL` is JSON. Other errors, such as a cancelled statement (`57014`), come from PostgreSQL.

| Code | When |
|---|---|
| `EmptyQuery` | The query has no Tamil or Latin word |
| `QueryTooLong` | Over 200 Unicode characters, not counting whitespace at the ends |
| `InputTooLarge` | A line over 4,096 bytes, or any other text over 1 MiB |
| `UnknownRulesVersion` | Version 0, or above 1 |
| `StatsInvalid` | A word in 0 songs, or in more songs than there are |
| `InvalidInput` | An unknown profile, a negative version, or JSON of the wrong shape or size |

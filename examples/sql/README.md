# Search in SQL

A complete Tamil and Tanglish search inside PostgreSQL, in one file: [search.sql](search.sql). It needs only the `pg_tamil` extension ([install it](../../README.md#postgresql-extension)) and `pg_trgm`, which comes with PostgreSQL.

On the 3,000 queries of the [Thirukkural benchmark](../../benchmarks/thirukkural/README.md) it gave the same lines, order and scores as the search app, every time.

## Set it up

```sh
psql -d yourdb -f examples/sql/search.sql
```

This creates the table `lines`, two indexes, the materialized view `word_counts` and three functions. If you have a table already, copy the file and change the names.

```sql
INSERT INTO lines (passage_id, line_no, line) VALUES
  (1, 1, 'அகர முதல எழுத்தெல்லாம் ஆதி'),
  (1, 2, 'பகவன் முதற்றே உலகு'),
  (2, 1, 'கற்றதனால் ஆய பயனென்கொல் வாலறிவன்');
REFRESH MATERIALIZED VIEW word_counts;
```

- A **passage** is a song, a poem, or any text whose lines follow each other. Number its lines 1, 2, 3 and so on. If your rows do not belong together, give each its own `passage_id`.
- PostgreSQL fills `keys` itself and updates it when a line changes.
- A line may have up to 4,096 bytes, which is about 1,300 Tamil characters.

## Search

```sql
SELECT * FROM search_lines('agara mudhala ezhuthellam');
--  id | passage_id | line_no | line                       | score
--   1 |          1 |       1 | அகர முதல எழுத்தெல்லாம் ஆதி | 6906

SELECT * FROM search_passages('ezhuthellam aathi bagavan');  -- runs over two lines
--  passage_id | line_nos | score
--           1 | {1,2}    |  6000
```

| Function | Gives |
|---|---|
| `search_lines(query)` | The matching lines, best first |
| `search_passages(query)` | The matching passages, best first, with the lines that matched |
| `search_ranking(query)` | Everything as JSON, with the reasons and the matching parts. [The format](../../docs/en/sql-functions.md#tamil_plan_queryquery-text-version-integer-stats-jsonb--jsonb) can still change |

No rows means that nothing matched well enough. A query without a Tamil or Latin word raises an error, `EmptyQuery`.

## Keep the word counts fresh

Search gives less weight to a word that most passages have. It takes this from `word_counts`, which PostgreSQL does not update by itself. After you add or change lines, run:

```sql
REFRESH MATERIALIZED VIEW CONCURRENTLY word_counts;
```

New lines are found without it, but words are weighed by the old counts.

## Speed

| Collection | Time per search |
|---|---|
| The Thirukkural, 2,660 lines | Half took under 7 ms, 95% under 21 ms |
| 100,000 made-up lines | Half took 50 to 130 ms, 95% under 270 ms, depending on the kind of query |

Both are from one laptop with a local database, one search at a time. Exact text is found by reading every line, so the time grows with the collection. Larger ones have not been measured.

## What the app does and this does not

- **Reviewed spellings (aliases).** The app can store a spelling for one line that no rule covers.
- **Opening lines.** For a short query, the app also looks through the opening lines of all songs. Here such a line can be missed if more than 50 others sound at least as close.
- **Two lines typed as one word.** The app finds `ஆதிபகவன்`, where `ஆதி` ends one line and `பகவன்` starts the next. Here you have to type `ஆதி பகவன்`.
- **Several editions, song pages, highlighting and feedback.**

The [tests](../../benchmarks/thiruppugazh/baselines/test/runS.test.ts) compare this file with the app on every fixture query, and run in CI on PostgreSQL 16, 17 and 18.

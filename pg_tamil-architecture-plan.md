# pg_tamil | Architecture and implementation plan

**Status** Proposed design · **Revision** 0.3 · **Date** 12 December 2026  
**First application** Thiruppugazh line and song search · **Initial target** PostgreSQL 16–18, UTF-8

A listener types `muthai tharu pathi`. The first result should show **முத்தைத்தரு பத்தித் திருநகை**, identify the song and edition, highlight the matching words, and offer the surrounding verse. The same engine should also handle a reader who pastes exact Tamil text. These are the two acceptance tests that drive the design.

Build a shared Rust library for Tamil analysis and expose it through a WebAssembly binding for the application server. Keep original text in PostgreSQL. Compute searchable representations when content changes, retrieve candidate rows with ordinary indexes, then rank the shortlist against the original. For Next.js on Neon, run the Rust logic in the Node.js runtime and send the resulting keys to PostgreSQL. A thin pgrx extension gives SQL users the same functions, built after the retrieval gate shows the core is worth packaging.

> **First decision gate** Measure what this adds over a well-configured PostgreSQL search. At roughly 1,320 songs, exact lookup is already straightforward. The project earns its place if it retrieves more correct lines from the way people actually type or remember them.

## 1. Scope and decisions

| Decision | Reason | Revisit when |
|---|---|---|
| Keep UTF-8 `text` as the source of truth | Editions, spelling, punctuation and line breaks remain recoverable | A concrete storage limitation emerges |
| Use one deterministic Rust core | Native and managed deployments can share rules and test fixtures | A binding cannot meet measured requirements |
| Ship the WASM binding first, pgrx second | Neon will not host our binary. One WASM artifact runs on macOS development machines and Linux servers | Profiling shows WASM misses the latency budget, then add napi-rs |
| Store search data separately and version it | A new transliteration rule can be tested and rolled back | A simple deployment needs only one immutable expression |
| Apply `pg_trgm` only to ASCII keys the core generates | Trigram extraction on Tamil script depends on the database locale and splits words at every pulli and vowel sign | A measured Tamil letter n-gram index beats it on recall and size |
| Start with B-tree, GIN and GiST over derived keys | Existing operators provide practical ways to shortlist candidates | Query plans demonstrate a bottleneck after tuning |
| Use bounded புணர்ச்சி rules, then curated aliases | Regular joins such as குற்றியலுகரம் elision need no review per line. Aliases cover what no bounded rule produces | A rule generalises to unseen songs without excessive false matches |
| Keep models optional | Exact and spelling-based search must work offline | A labelled task requires semantic understanding |

**First release** covers exact and partial Tamil, alternate spacing, Tanglish, bounded typo tolerance in both scripts, line and song retrieval, and an explanation of each match. General grammar analysis, open-ended classical word splitting, custom index access methods and semantic question answering are follow-up research.

## 2. System design

```mermaid
flowchart TD
    A["Importer or editor"] --> B["Analyse changed text"]
    C["Search request"] --> D["Analyse query"]
    R["Versioned Tamil rules and dictionaries"] --> B
    R --> D
    B --> E["Original songs and lines"]
    B --> F["Derived line and song keys"]
    F --> G["PostgreSQL indexes"]
    D --> H["Indexed candidate queries"]
    G --> H
    H --> I["Merge candidates and rank"]
    E --> I
    I --> J["Original lines, highlights and match reasons"]
```

The importer and search endpoint call the same analysis code with the same profile and rules version. Document analysis can do more work up front. Query analysis has a strict limit on alternatives so ambiguous input cannot trigger an unbounded search.

### Responsibilities

| Component | Owns | Interface |
|---|---|---|
| `tamil-core` | NFC and search normalization, Tamil letters, token boundaries, mixed scripts and the offset map back to the original | Text in, ordered tokens and spans out |
| `tamil-search` | ASCII keys, Roman skeletons, புணர்ச்சி variants, query expansion, weighted distance and ranking | Query plan and ranked match explanations |
| `tamil-resources` | Versioned generic rule tables, test vocabulary and later FST dictionaries | Read-only bundle with profile, version, source and checksum |
| WASM binding | Server-side analysis and ranking for managed PostgreSQL | Same inputs and outputs as the SQL wrapper |
| `pg_tamil` | SQL functions, extension upgrades and integration tests | Thin pgrx wrapper around the core, built after phase 4 |
| Reference app | Edition imports, reviewed aliases, search SQL, result grouping, display and feedback | Next.js API and Thiruppugazh search page |

Keep song numbers, temple metadata and edition-specific aliases in the application database. `tamil-resources` holds only generic rules. A developer indexing addresses should be able to use the same core without importing a devotional vocabulary.

### Deployment choices

```mermaid
flowchart TD
    A["Shared Rust implementation"] --> C["WASM binding"]
    A --> B["pgrx extension, after phase 4"]
    C --> E["Next.js server, Node.js runtime"]
    E --> F["Managed PostgreSQL such as Neon"]
    B --> D["Self-hosted PostgreSQL"]
    D --> G["Shared schema and test corpus"]
    F --> G
```

- **Managed installation.** Use ordinary SQL and supported extensions: `pg_trgm`, `btree_gist` and `btree_gin`, all in [Neon's catalogue](https://neon.com/docs/extensions/pg-extensions). Compute keys on the application server and return only candidate rows for ranking. The first release must run without a provider installing our Rust binary.
- **Neon connections.** Run search routes in the Next.js Node.js runtime. Do not promise Edge support until the WASM package is tested there. Neon's pooled endpoint uses PgBouncer in transaction mode, so session state does not survive between transactions. Send parameterized statements and let the driver bind values. Never rely on SQL-level `PREPARE`, session `SET` or advisory locks held across requests. Use `SET LOCAL` inside a transaction for per-query settings such as `statement_timeout`. See [connection pooling](https://neon.com/docs/connect/connection-pooling) and the [serverless driver](https://neon.com/docs/serverless/serverless-driver).
- **Native installation.** Package the extension for each supported PostgreSQL major. A pgrx extension is untrusted C code, so a superuser or the hosting provider installs the package and runs `CREATE EXTENSION pg_tamil`. Expose analysis functions and a scorer that can run on shortlisted rows.
- **Parity rule.** Feed the same fixtures through both adapters. Require byte-identical keys, spans, match reasons, integer scores and ordering under a pinned rules version. Keep one shared set of SQL templates for candidate retrieval. Parity is a CI gate from phase 2 onward and covers whatever the core implements at that point.

## 3. What the engine must recognise

| Input | Desired behaviour | Mechanism |
|---|---|---|
| `பத்தித் திருநகை` | Return the containing line and exact span | Literal substring on the normalized key, verified against the original |
| `முத்தைத் தரு` | Find `முத்தைத்தரு` | Compact ASCII key with source offsets |
| `முத்தை தரு` | Find `முத்தைத்தரு` although the doubled `த்` is missing | Bounded புணர்ச்சி variant: insert or drop a doubled hard consonant at a word join |
| `muthai tharu pathi` | Retrieve the Tamil opening line | Roman skeleton retrieval, then ranking by precise Roman key, coverage and order |
| `அத்திக்கு இறை` | Find `அத்திக்கிறை` | குற்றியலுகரம் elision rule. A reviewed alias covers readings no rule produces |
| `திருனகை` | Find `திருநகை`, ranked below any exact match | Tamil-script typo folding into the same skeleton |
| `முத்தை சரவண` | Retrieve a song with evidence on two lines | Per-fragment line retrieval intersected by song, with a supporting span on each line |
| `palli` | Permit both `பள்ளி` and `பல்லி` | Keep alternatives distinct and rank with context |
| `பள்ளி` | Prefer the exact Tamil spelling over `பல்லி` | Exact-match priority and conservative fallback |

The [Kaumaram text and commentary for song 6](https://kaumaram.com/thiru/nnt0006_u.html) show why spacing rules are not enough. Removing spaces from `அத்திக்கு இறை` produces `அத்திக்குஇறை`. The printed line contains `அத்திக்கிறை`. The join follows a regular rule: a short final `உ` after a hard consonant drops before a vowel, and the consonant takes the following vowel sign. Generate such joins as bounded query variants. Record a curated alias, tied to its source span with edition and review status, only for readings that no bounded rule produces, such as commentary-specific word splits.

### Analysis pipeline

1. **Preserve the input.** Keep the original Unicode string. Normalization returns a working string and an offset map from every normalized boundary back to an original UTF-8 byte offset. NFC changes byte lengths: decomposed `ொ`, `ோ`, `ௌ` and `ஔ` shrink from 9 or 6 bytes to 6 or 3. Segment Tamil, Latin, digits and punctuation so a query such as `முருகன் temple` can use more than one script.
2. **Apply search normalization.** On top of NFC, and only in search keys: remove ZWJ, ZWNJ, ZWSP, soft hyphen and BOM. Map NBSP and other spaces to a normal space. Fold `ஶ` (U+0BB6) to `ஸ`, `ெ`+`ள` to `ௌ` and `ஒ`+`ள` to `ஔ`. Reorder vowel signs entered in the wrong order. Drop editorial ellipses. Record every rule in the offset map and tie the rule set to the rules version.
3. **Identify Tamil letters.** `தமிழ்` is five Unicode code points and three Tamil letters: `த`, `மி`, `ழ்`. Implement letters as a dedicated Tamil state machine, not raw UAX #29 grapheme clusters. Document behaviour for pulli, vowel signs, `ஃ`, Grantha letters, `க்ஷ` and `ஸ்ரீ` (one letter each by convention, two clusters under UAX #29), joiners, numerals and isolated marks. Preserve unknown input and return a diagnostic where helpful.
4. **Track source spans.** Use half-open UTF-8 byte ranges internally. SQL functions return 1-based code-point offsets to match `substr` and `strpos`. JSON spans carry UTF-16 offsets with an explicit unit field. A normalized, compacted, transliterated or expanded match must highlight complete letters in the original. Regenerate offsets on shortlisted lines if storing every span is expensive.
5. **Build separate keys.** Retain:
   - a normalized Tamil key with spaces, for exact matching;
   - `compact_ascii`, a lossless ASCII encoding of the compact Tamil text that distinguishes `ல`, `ள` and `ழ`;
   - `roman_key`, a precise lowercase Tanglish-style key used for display, explanations and as the source of the skeleton. Ranking cost against it is deferred past version 1 (amendment A3);
   - `roman_skeleton`, a lossy retrieval key applied identically to documents and to queries in either script. It collapses doubled consonants, `th/t/d/dh`, `k/g/h`, `ch/s/j`, `p/b/f`, `zh/l/L`, `n/N`, `r/R`, vowel length and `ai/ei`. `ay` is not folded (contracts C7).

   Store reviewed alternate readings separately. Never collapse `ல`, `ள` and `ழ` in the exact or compact keys.
6. **Generate bounded alternatives.** Allow at most three alternatives per token, combined by cost into at most eight whole-query strings. Always keep the literal form. At each word join, add the bounded புணர்ச்சி variants: insert or delete a doubled `க்`, `ச்`, `த்` or `ப்` before the matching hard consonant, and apply குற்றியலுகரம் elision before a vowel. Tune the caps against missed matches and latency.
7. **Add morphology later.** Begin with a small reviewed lexicon. Compare suffix rules and finite-state transducers on held-out examples such as `மரங்களிலிருந்து` → `மரம்`. Return multiple analyses where appropriate. Measure gains against PostgreSQL's Tamil Snowball stemmer.

### Proposed developer API

All `tamil_*` functions below are design contracts. The SQL examples in section 4 use existing PostgreSQL features.

| Function | Return | Intended use |
|---|---|---|
| `tamil_letters(text)` | `text[]` | Inspect segmentation |
| `tamil_length(text)` | `integer` | Count Tamil-aware units under documented mixed-script rules |
| `tamil_normalize(text, version)` | `text` | Apply the versioned search normalization |
| `tamil_tokenize(text, version)` | Rows of token, script, `start_char` and `end_char` | Debug tokenization and highlighting |
| `tamil_search_keys(text, profile, version)` | `jsonb` | Inspect or materialize document keys |
| `tamil_candidates(text, profile, version)` | Rows of variant, kind and integer cost | Inspect bounded query expansion |
| `tamil_explain_match(text, query, profile, version)` | `jsonb` | Show matched spans, evidence and penalties |

Keep the hot path typed in Rust. Use JSON for diagnostics and integration boundaries.

**Volatility contract.** Mark a function `IMMUTABLE` only if its output depends solely on its arguments and on a compiled-in, frozen bundle selected by `version`. An unknown version raises an error. An extension upgrade must never change the output for a version it already ships, and CI asserts golden outputs for every shipped version. Mark functions without a version argument, or that read editable dictionaries, `STABLE`. Mark all of them `STRICT PARALLEL SAFE`. PostgreSQL [restricts generated expressions](https://www.postgresql.org/docs/18/ddl-generated-columns.html) and expression indexes to immutable functions, so a mislabelled function silently corrupts an index after an upgrade.

**Determinism contract.** Use integer fixed-point costs and scores, never floats. Never let `HashMap` iteration order reach an output. Use `BTreeMap` or sort by stable keys. Pin the Rust toolchain, `Cargo.lock`, Unicode data version and segmentation crates per rules version. Never substitute JavaScript or PostgreSQL `normalize()` for the core's normalization. Return errors across the WASM and FFI boundaries instead of panicking.

## 4. PostgreSQL schema and retrieval

Use a stable internal song ID per edition. Display the published number as text, since editors can use different numbering systems. The importer keeps an immutable snapshot of the source and assigns each searchable line a position and a kind. Headings, the rhythmic introduction (சந்தக் குழிப்பு) and commentary never silently enter lyric results.

### Locale gate

Before trusting any text-search or trigram result, run this on every target, including local, CI and each Neon branch:

```sql
SELECT datcollate, datctype, datlocprovider
FROM pg_database WHERE datname = current_database();

SELECT show_trgm('muttait taru'), show_trgm('முத்தைத்தரு');
```

The ASCII result must be identical everywhere. The Tamil result shows why trigram indexes stay off Tamil script. Under a `C` ctype it is empty, and under UTF-8 locales words fragment at the pulli and at vowel signs. The default text-search parser that `to_tsvector` uses classifies characters the same way. Record the output in the benchmark report.

### Starting schema

The following DDL is a design sample for a fresh UTF-8 database with permission to enable the three extensions. It targets the literature profile.

```sql
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS btree_gist;
CREATE EXTENSION IF NOT EXISTS btree_gin;

CREATE TABLE editions (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    code text NOT NULL,
    revision text NOT NULL,
    source_url text NOT NULL,
    licence_terms text NOT NULL,
    manifest_sha256 text NOT NULL,
    imported_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (code, revision)
);

CREATE TABLE rules_versions (
    version integer PRIMARY KEY,
    profile text NOT NULL,
    bundle_sha256 text NOT NULL,
    status text NOT NULL
        CHECK (status IN ('backfilling', 'ready', 'active', 'retired')),
    activated_at timestamptz
);
CREATE UNIQUE INDEX rules_one_active ON rules_versions (profile)
    WHERE status = 'active';

CREATE TABLE songs (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    edition_id bigint NOT NULL REFERENCES editions(id),
    song_number text NOT NULL,
    work_id text,              -- links the same song across editions
    title text NOT NULL,
    temple text,
    source_ref text NOT NULL,
    raw_import_text text NOT NULL,  -- immutable snapshot for audit
    revision integer NOT NULL DEFAULT 1,
    UNIQUE (edition_id, song_number)
);

CREATE TABLE song_lines (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    song_id bigint NOT NULL REFERENCES songs(id) ON DELETE CASCADE,
    stanza_no integer,         -- edition's verse number; NULL for a single stanza
    line_no integer NOT NULL CHECK (line_no > 0),
    line_kind text NOT NULL DEFAULT 'lyric'
        CHECK (line_kind IN ('lyric', 'heading', 'chandam', 'refrain')),
    original_text text NOT NULL,
    UNIQUE (song_id, line_no)
);

CREATE TABLE song_commentary (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    song_id bigint NOT NULL REFERENCES songs(id) ON DELETE CASCADE,
    line_id bigint REFERENCES song_lines(id) ON DELETE CASCADE,
    body text NOT NULL,
    source_ref text NOT NULL
);
CREATE INDEX song_commentary_song ON song_commentary (song_id);
CREATE INDEX song_commentary_line ON song_commentary (line_id);

CREATE TABLE line_search (
    line_id bigint NOT NULL REFERENCES song_lines(id) ON DELETE CASCADE,
    rules_version integer NOT NULL REFERENCES rules_versions(version),
    source_revision integer NOT NULL,
    normalized text NOT NULL,
    compact_ascii text NOT NULL,
    roman_key text NOT NULL,
    roman_skeleton text NOT NULL,
    PRIMARY KEY (line_id, rules_version)
);

CREATE TABLE song_search (
    song_id bigint NOT NULL REFERENCES songs(id) ON DELETE CASCADE,
    rules_version integer NOT NULL REFERENCES rules_versions(version),
    source_revision integer NOT NULL,
    terms text[] NOT NULL,     -- normalized tokens from tamil-core
    PRIMARY KEY (song_id, rules_version)
);

CREATE TABLE line_aliases (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    line_id bigint NOT NULL REFERENCES song_lines(id) ON DELETE CASCADE,
    line_sha256 text NOT NULL,  -- invalidates the alias if the line changes
    span_start_byte integer NOT NULL,
    span_end_byte integer NOT NULL,
    alias_text text NOT NULL,
    provenance text NOT NULL,
    review_state text NOT NULL
        CHECK (review_state IN ('proposed', 'approved', 'disabled')),
    CHECK (span_start_byte >= 0 AND span_end_byte > span_start_byte)
);
CREATE INDEX line_aliases_line ON line_aliases (line_id);

CREATE TABLE alias_search (
    alias_id bigint NOT NULL REFERENCES line_aliases(id) ON DELETE CASCADE,
    rules_version integer NOT NULL REFERENCES rules_versions(version),
    compact_ascii text NOT NULL,
    roman_skeleton text NOT NULL,
    PRIMARY KEY (alias_id, rules_version)
);

CREATE INDEX line_normalized_eq ON line_search (rules_version, md5(normalized));
CREATE INDEX line_compact_trgm ON line_search
    USING gin (rules_version, compact_ascii gin_trgm_ops);
CREATE INDEX line_skeleton_gist ON line_search
    USING gist (rules_version, roman_skeleton gist_trgm_ops (siglen = 64));
CREATE INDEX song_terms_gin ON song_search USING gin (rules_version, terms);
CREATE INDEX alias_compact_trgm ON alias_search
    USING gin (rules_version, compact_ascii gin_trgm_ops);
CREATE INDEX alias_skeleton_gist ON alias_search
    USING gist (rules_version, roman_skeleton gist_trgm_ops (siglen = 64));
```

Notes on the schema:

- `song_lines.original_text` is the single editable source of truth. `songs.raw_import_text` is never edited after import.
- The equality index hashes `normalized`. Long Tamil lines take three bytes per code point and can exceed the roughly 2,700-byte B-tree entry limit. Query it with `md5(normalized) = md5($1) AND normalized = $1`.
- `btree_gist` and `btree_gin` put `rules_version` inside each index, so scans during a dual-version backfill do not read and discard the other version's rows. Partitioning `line_search` by `rules_version` is the alternative. It also turns retiring a version into `DROP TABLE`. Benchmark both with two populated versions.
- `siglen = 64` is a starting point. Tune it in the scale runs, since the default 12-byte signature saturates on long keys.
- Aliases are reviewed once and stay independent of rules versions. Their search keys are re-derived into `alias_search` for each version. Only `approved` aliases whose `line_sha256` still matches the line take part in production searches. An alias can be disabled without rewriting the song.
- Evaluation labels refer to natural keys, `(edition code, revision, song_number, line_no)`, never to identity columns. Identity values change when the database is rebuilt.

### Candidate branches

The statements below use driver-bound `$n` parameters and run unchanged on Neon's pooled endpoint. In a direct `psql` benchmark session you may wrap them in `PREPARE` to inspect generic plans. `tamil-search` produces the plan. The application's candidate executor builds every SQL parameter from it, including LIKE escaping and `%` wrapping (contracts C15).

#### Branch A · Literal Tamil fragment

```sql
-- $1 normalized query, $2 rules version
SELECT l.song_id, l.line_no, l.original_text
FROM line_search AS k
JOIN song_lines AS l ON l.id = k.line_id
WHERE k.rules_version = $2
  AND l.line_kind = 'lyric'
  AND $1 <> ''
  AND strpos(k.normalized, $1) > 0
ORDER BY l.song_id, l.line_no
LIMIT 200;
```

Both sides go through the same normalization, so NFD input and stray joiners still match. The span is then mapped back to `original_text` through the offset map. At the initial corpus size, a sequential scan is acceptable. Measure it before adding an index. For Run A in section 6, the plain-SQL equivalent is `strpos(normalize(original_text, NFC), normalize($1, NFC)) > 0`.

#### Branch B · Compact spacing-insensitive fragment

```sql
-- $1 LIKE-escaped compact_ascii of the query, $2 rules version
SELECT k.line_id
FROM line_search AS k
WHERE k.rules_version = $2
  AND length($1) >= 3
  AND k.compact_ascii LIKE '%' || $1 || '%'
ORDER BY k.line_id
LIMIT 200;
```

The ASCII encoding makes trigram extraction independent of the database locale. A match can start in the middle of an encoded letter, so verify each candidate on the normalized Tamil key before accepting it. For queries shorter than three ASCII characters, use Branch A only.

#### Branch C · Roman skeleton shortlist

```sql
-- $1 up to eight skeleton variants, $2 rules version, $3 per-variant limit
SELECT line_id, variant, distance
FROM (
    SELECT DISTINCT ON (c.line_id) c.line_id, c.variant, c.distance
    FROM unnest($1::text[]) AS v(variant)
    CROSS JOIN LATERAL (
        SELECT k.line_id, v.variant,
               v.variant <<-> k.roman_skeleton AS distance
        FROM line_search AS k
        WHERE k.rules_version = $2
        ORDER BY v.variant <<-> k.roman_skeleton  -- no tie-breaker here
        LIMIT $3
    ) AS c
    ORDER BY c.line_id, c.distance, c.variant
) AS best
ORDER BY distance, line_id
LIMIT 100;
```

`a <<-> b` is one minus `word_similarity(a, b)`. It compares the query with the best-matching extent of the longer key, so the query goes on the left. GiST supports this nearest-neighbour ordering through the commutator `<->>`. One round trip covers every variant. Keep the inner `ORDER BY` on distance alone. Adding `k.line_id` there replaced the GiST index scan with a sequential scan and sort when we tested PostgreSQL 14 with 22,000 rows. Make the result deterministic at the outer level instead. Over-fetch each variant (`$3` = 60 for a final cap of 50 per variant), then apply `ORDER BY distance, line_id` before the global cap. Parity tests compare the results after this final ordering. Re-check both plans on PostgreSQL 16–18. This branch returns the nearest candidates even when all are poor, so apply the acceptance threshold before displaying any result. Tamil-script queries with typos use the same branch after folding into a skeleton.

#### Branch D · Fragments in different lines

```sql
-- $1 array of whole tokens from tamil-core, $2 rules version
SELECT s.song_id
FROM song_search AS s
WHERE s.rules_version = $2
  AND s.terms @> $1::text[]
ORDER BY s.song_id
LIMIT 50;
```

This matches whole tokens only. `முத்தை` is embedded in the token `முத்தைத்தரு` and will not match here. For fragments, run Branch A or B once per fragment and intersect the song IDs. Present each matching span in its own line. Never concatenate separated words into a fabricated quotation. The parser-based `to_tsvector` route is kept only as comparison Run B, because its word boundaries depend on the locale.

#### Branch E · Approved aliases

Run Branches B and C against `alias_search` joined to `line_aliases`, filtered to `review_state = 'approved'` and a matching `line_sha256`. Return the alias's source span on the original line.

### Index selection rules

| Need | First approach | Check before expanding |
|---|---|---|
| Whole-line equality | B-tree on version and `md5(normalized)` | Compare with a scan at small scale |
| Literal fragment | `strpos` on the normalized key | Sequential scan time at the actual corpus size |
| Variable spacing | Escaped `LIKE` on `compact_ascii` with trigram GIN | Recall against Branch A on the pilot labels |
| Roman or typo fragment | GiST word distance on `roman_skeleton` | Measure candidate recall before reranking |
| Cross-line matching | GIN on song-level `terms text[]` plus per-fragment intersection | Confirm coverage and original spans |
| Tamil-specific n-grams | Optional GIN on Rust-generated letter n-gram arrays | Compare index bytes and recall against `compact_ascii` trigrams |

Use `EXPLAIN (ANALYZE, BUFFERS)` with real parameters on a disposable benchmark database, or a Neon branch, with one and with two populated rules versions. Record actual plans, rows removed by filters and buffer reads. Keep indexes only when their measured retrieval benefit justifies their storage and write cost.

## 5. End-to-end search behaviour

### Write path

1. **Entry gate.** Obtain written redistribution terms for the chosen edition before importing. Store them in `editions`. Count songs and lines from the import manifest. Treat 1,320 songs as a planning estimate.
2. Save each original song and its ordered lines. Derive keys in the application with the active profile and rules bundle **before** opening the transaction.
3. Write the source rows, line keys and song terms in one transaction. On Neon, choose one of two patterns:
   - a single data-modifying CTE with `RETURNING`, sent over HTTP; or
   - one checked-out WebSocket `Pool` client with `BEGIN`, `COMMIT` and `ROLLBACK` on the error path, needed when later statements depend on earlier results.

   Never spread a transaction over separate HTTP requests or pool checkouts. Use the direct, unpooled endpoint for bulk backfills. Keep each batch well below the driver's 64 MB request limit.
4. **Concurrency.** On a line edit, lock the song row (`SELECT ... FOR UPDATE`), increment `songs.revision`, rebuild the affected line keys and the song terms, and stamp them with `source_revision`. A backfill writes only where `source_revision` still equals the song's current revision. This stops it overwriting a newer edit. Give the application one write path, to prevent stale derived rows.
5. Check for missing keys, duplicate line numbers, mismatched source hashes and stale aliases. Keep commentary in `song_commentary`.

### Read path

```mermaid
flowchart TD
    Q["Normalise query, detect scripts, check length"] --> E["Literal and compact search"]
    Q --> T["Roman skeleton search"]
    Q --> S["Song fragments and aliases"]
    E --> M["Merge by song and line ID"]
    T --> M
    S --> M
    M --> R["Score and verify source spans"]
    R --> A{"Enough evidence?"}
    A -->|Yes| H["Return lyrics and explanation"]
    A -->|No| N["No confident match or labelled suggestions"]
```

Reject queries longer than 200 code points at the API, before analysis, and rate-limit the endpoint. Disable the fuzzy branches for queries shorter than three Latin characters or two Tamil letters.

For `muthai tharu pathi`, derive a few plausible skeletons, send them in one Branch C statement, merge duplicate line IDs, and verify the best spans against the original. **Candidate budget:** each fuzzy branch returns at most 100 distinct line IDs in total after merging its variants, with a per-variant limit of 50. Exact-tier hits do not count against the budget. Track the candidate miss rate separately from ranking failures.

**Initial ranking policy**

1. Prefer exact original and exact normalized phrases. Reserve the next tier for compact matches, rule-generated புணர்ச்சி variants and verified aliases.
2. Rank approximate matches by token coverage, word order, closeness to the best matching span and transliteration cost against the precise `roman_key`. Treat skeleton-only agreement as a weaker signal. Avoid penalising a short query just because the line is long.
3. Weight terms by inverse song frequency. Almost every song ends in `பெருமாளே`, so a token that occurs in more than 20% of songs cannot be the only evidence for a match.
4. Group song-level results by song, keep the best supporting lines, and break remaining ties by stable identifiers. Require stronger evidence for short, ambiguous queries.
5. Compute scores as integers. Tune thresholds on development data. Label scores as ranking signals. Only report probabilities after independent calibration.

An illustrative application response after span verification follows. The edition code is a placeholder until redistribution terms are settled.

```json
{
  "edition_code": "pilot-edition",
  "song_number": "6",
  "line_no": 1,
  "line_id": 6001,
  "source_revision": 1,
  "query": "muthai tharu pathi",
  "original_line": "முத்தைத்தரு பத்தித் திருநகை",
  "spans": [{ "start": 0, "end": 19, "unit": "utf16" }],
  "matched_text": "முத்தைத்தரு பத்தித்",
  "rank_tier": "approximate",
  "match_kind": "transliteration",
  "evidence": ["ordered_terms", "roman_skeleton"],
  "score": 6873,
  "rules_version": 1
}
```

### Rules upgrades and rollback

On Neon, the application binding has a rules bundle compiled in. During a rolling deploy, old and new instances run side by side, so a single database-wide "active version" would let an old instance compare its query keys with new document keys.

1. Register the new bundle in `rules_versions` with status `backfilling` and its checksum.
2. Rehearse on a [Neon branch](https://neon.com/docs/introduction/branching) first. Backfill there, run `EXPLAIN (ANALYZE, BUFFERS)` and the held-out benchmark, and try an interrupted backfill, a concurrent edit and a rollback.
3. Backfill production in batches while the write path dual-writes keys for both versions. Verify that every line and song has keys at its current `source_revision`.
4. Mark the version `ready`, deploy builds that carry it, then mark it `active`.
5. Every query passes its own compiled rules version. A version's keys are retired only after no deployed build references it, and the previous bundle stays available through the rollback window.
6. Revert by redeploying the previous build. An index rebuild alone cannot repair outdated derived keys.

## 6. Thiruppugazh evaluation plan

Start with 50 hand-reviewed queries spanning 20 songs, including similar-looking wrong answers. Use this pilot to refine labels. Grow to 1,350 distinct queries before making a public quality claim.

| Query class | Count | What counts as correct |
|---|---:|---|
| Exact Tamil | 100 | Hit@1 = 100%, and every occurrence of the phrase is returned |
| Partial Tamil | 100 | The correct line contains the fragment |
| Spacing and punctuation | 100 | The printed line survives changes to separators |
| Tanglish | 300 | Natural spellings retrieve the intended Tamil line |
| Typos and sound variants, both scripts | 250 | The correct line outranks confusable alternatives |
| Literary and புணர்ச்சி variants | 100 | Two reviewers confirm the interpretation |
| Cross-line fragments | 100 | The right song and supporting lines are returned |
| Negative, absent from the corpus | 200 | The system abstains |
| Ambiguous, several valid targets | 100 | All valid alternatives appear in the top five |
| **Total** | **1,350** | |

Collect spellings from Tamil readers before showing them generated variants. Store query, category, natural keys of acceptable lines, expected spans, plausible wrong matches, annotator and review status.

**Splits.** Split by song family and hold out about 40% of song families as a frozen test set. Each gated class has dev and test minima (contracts C17), and the opening-line family stays in dev. Keep every spelling of the same example in one split. Where possible, keep annotators disjoint between splits so one reader's spelling habits do not leak. Freeze the test set before tuning.

**Aliases.** Split first. Then curate aliases only from development song families, and freeze the alias table before any test run. Report test metrics with and without alias-served queries.

**Agreement.** Two independent reviewers label the literary class. Report Cohen's κ.

### Comparison runs

| Run | System | Question |
|---|---|---|
| A | Literal substring on NFC text and compact normalized text in plain SQL | How much does straightforward SQL solve? |
| B | PostgreSQL full-text search with the `simple` configuration (PostgreSQL ships no Tamil configuration), with locale and `ts_debug` output logged | What does the built-in parser add, and where does it split words? |
| C | Normalized Tamil and a simple Roman transliteration with `pg_trgm` | How far does a conventional application implementation go? |
| D | Shared core running in the Next.js server | What improvement comes from Tamil rules and reranking? |
| E | Same core running through pgrx | What changes in latency, transfer size and maintenance? |

Runs D and E must return identical results for the same candidates. Compare D against C to measure linguistic value. Run D and E against the same self-hosted PostgreSQL instance when comparing latency, so that the deployment is the only variable. Remove one feature at a time to measure the contribution of புணர்ச்சி rules, aliases, skeleton keys and reranking.

### Measures and proposed release gates

- **Exact search:** preserve every expected literal hit in the regression suite, including repeated phrases. Verify spans against the original Unicode text.
- **Accuracy:** measure line Hit@1 and Hit@5, mean reciprocal rank and song Hit@5 separately. Hit@5 means at least one accepted result appears in the first five. For queries with many relevant lines, also report the fraction of relevant lines retrieved.
- **First research targets:** 95% Tanglish Hit@5, 90% typo Hit@5 and 85% literary Hit@5 on unseen, non-alias queries. These are goals to test, with no measured results yet.
- **Statistics:** report per-category counts with confidence intervals from a bootstrap clustered by song family. Compare systems with paired tests on the same queries, using McNemar's test or a paired bootstrap. A 100-query class at 85% has a 95% interval of roughly 77–91%, so do not claim small gains.
- **Candidate recall:** at least 98% of accepted lines must survive into the candidate set before ranking. This is a proposed threshold.
- **False matches:** at most 5% of negative queries may receive a confident result. This is a proposed threshold. Inspect wrong pairs such as `பள்ளி` and `பல்லி`.
- **Parity:** 100% identical output between adapters on all fixtures.
- **Cost:** record p50 and p95 latency, candidate counts, index bytes, import time, update cost and network payload. Measure database time separately from end-to-end API time. Publish hardware, locale, PostgreSQL version, cache state, concurrency and corpus checksum.
- **Neon latency regimes:** report warm compute with a warm cache, warm compute with a cold cache, and resume from scale-to-zero separately. Record compute size, region, pool mode and the autosuspend setting. See [scale to zero](https://neon.com/docs/introduction/scale-to-zero).
- **Scale experiments:** measure the actual collection first. Then use labelled synthetic or licensed corpora at 100,000 and one million lines. Target a warm-cache database p95 under 20 ms at 100,000 lines and under 50 ms at one million lines, at a declared load. Avoid treating duplicate copies of a song as representative of varied search data.

**Ship decision.** Preserve exact retrieval, demonstrate a statistically supported gain over the strongest applicable baseline on held-out user spellings, pass the parity and locale gates, settle text licences, and publish regressions. If the application binding and standard SQL already meet the goals, keep the native extension as a convenience for SQL users and document the measured trade-offs.

## 7. Delivery milestones

Indicative effort for one full-time engineer. Review time, corpus permissions and linguistic research can change the schedule. Each milestone ends with a demonstrable result.

| Phase | Effort | Deliverable | Exit test |
|---|---|---|---|
| 0 · Baseline | 1–2 weeks | Licence clearance for one edition, edition importer, locale gate, 50 pilot queries, comparison Runs A–C | Rebuild from an empty database and reproduce known misses by natural key |
| 1 · Text core | 2–3 weeks | Normalization with offset map, Tamil letters, mixed-script tokens, spans | Pass Unicode, pulli, vowel-sign, joiner, Grantha and original-highlight fixtures |
| 2 · WASM adapter | 1–2 weeks | WASM binding in the Next.js Node.js runtime and the parity CI harness | Golden fixtures pass for normalization, tokens and spans |
| 3 · Tanglish and joins | 3–5 weeks | ASCII keys, Roman skeleton, புணர்ச்சி variants, source alignment and spelling costs | At least 10 spellings from at least 5 readers each have the opening line among the actual Branch C candidates (top 50) with skeleton distance ≤ 0.35. Hit@1 for them is judged at G4 |
| 4 · Retrieval | 3–5 weeks | Indexed branches, ranking, thresholds and explanations | **Decision gate:** Run D beats Run C on development data. Publish plans, candidate recall and false-match comparisons |
| 5 · Reference app | 2–3 weeks | Next.js search, song context, reviewed aliases, benchmark report | Run locally and on Neon with the same fixtures and all three latency regimes |
| Q · Evaluation corpus | 3–6 weeks, parallel to phases 1–4 | Reader recruitment, 1,350 queries (A10), double review, frozen test split | κ reported for the literary class. Test split frozen before phase 4 tuning |
| 6 · pgrx extension | 2–3 weeks | SQL functions, PostgreSQL 16–18 matrix, Run E | Byte-identical parity with the WASM adapter |
| 7 · Linguistic research | 2–4 months, provisional, off the critical path | Suffix analysis, wider புணர்ச்சி rules and dictionary experiments | Improve unseen literary queries over curated and native baselines |
| 8 · Stable release | 1–2 months, provisional | Upgrade scripts, packaging, documentation and workload testing | Pass install, upgrade, rollback and parity tests on supported versions. Does not wait for phase 7 |

### Repository and release checklist

Start with a Cargo workspace. Keep small features as modules until they need independent release or testing.

| Path | Contents |
|---|---|
| `crates/tamil-core/` | Letters, tokenizer, Unicode normalization, offset maps and source spans |
| `crates/tamil-search/` | Transliteration, skeletons, புணர்ச்சி variants, search keys and ranking |
| `crates/pg-tamil/` | Extension control file, pgrx adapter and upgrades |
| `bindings/wasm/` | Next.js server adapter and shared parity tests |
| `resources/` | Generic rule bundles, dictionaries, licences and provenance |
| `sql/` | Application schema, migrations and candidate statements |
| `benchmarks/thiruppugazh/` | Corpus manifest, labels by natural key, comparison scripts and reports |
| `examples/thiruppugazh/` | Reference application and reproducible local setup |
| `docs/` | English and Tamil guides, design decisions and contribution process |

- [ ] Test extension installation and upgrades on PostgreSQL 16, 17 and 18. Pin a compatible pgrx toolchain and publish the tested matrix. Document that installation needs a superuser.
- [ ] Fuzz segmentation, empty inputs, repeated marks, long words and mixed scripts. Bound variant counts and input size at the API. Keep the WASM and FFI boundaries panic-free. pgrx converts a panic into an `ERROR`, but the Node worker must never crash on untrusted input. Keep dictionary and model downloads outside database queries.
- [ ] Bind SQL parameters, escape literal wildcard characters for pattern queries, set `statement_timeout` with `SET LOCAL`, and apply the same access controls to derived rows as to source rows.
- [ ] Publish code under the proposed Apache-2.0 licence after dependency review. Track text, audio, commentary, dictionaries and benchmark rights separately. The lyrics are centuries old, but an edition's text, segmentation and commentary can carry their own rights. Distribute an importer and permitted fixtures when redistribution rights are unclear.
- [ ] Provide a local Docker example, a Neon walkthrough that covers pooling and branching, contribution templates for linguistic corrections and a reproducible benchmark command.

## 8. Expansion after the reference application

| Profile | Reuse | Additional proof needed |
|---|---|---|
| Locations | Roman keys and ranked spelling variants | District-aware disambiguation and historic aliases |
| Person names | Literal and conservative phonetic retrieval | False matches on distinct people with similar names. Never merge identities automatically |
| Commerce | Mixed-script tokens, Roman lookup and typo handling | Catalogue-specific abbreviations and protected product codes |
| Legal archives | Preserved source text, edition metadata and span retrieval | Exact document numbers, dates and citation fidelity |
| Semantic retrieval | Ranked lexical results and source spans | Compare embeddings plus lexical search with lexical search alone on meaning-based questions |

A strong result on devotional lyrics supports that workload. Each additional domain needs its own labelled queries, error analysis and acceptance criteria.

## 9. Engineering references

- [PostgreSQL text search dictionaries](https://www.postgresql.org/docs/current/textsearch-dictionaries.html), [parsers](https://www.postgresql.org/docs/18/textsearch-parsers.html) and [Tamil Snowball algorithm](https://snowballstem.org/algorithms/tamil/stemmer.html) for the stemming baseline.
- [PostgreSQL text search debugging](https://www.postgresql.org/docs/current/textsearch-debugging.html), [GIN operator classes](https://www.postgresql.org/docs/16/gin-builtin-opclasses.html), [pg_trgm](https://www.postgresql.org/docs/18/pgtrgm.html) and [function volatility](https://www.postgresql.org/docs/18/xfunc-volatility.html) for token inspection, candidate retrieval and function labelling.
- [Neon connection pooling](https://neon.com/docs/connect/connection-pooling), [serverless driver](https://neon.com/docs/serverless/serverless-driver), [branching](https://neon.com/docs/introduction/branching), [scale to zero](https://neon.com/docs/introduction/scale-to-zero) and [extension catalogue](https://neon.com/docs/extensions/pg-extensions) for the managed path.
- [pgrx](https://github.com/pgcentralfoundation/pgrx) for the native extension.
- [Open-Tamil](https://github.com/Ezhil-Language-Foundation/open-tamil) and [IndicXlit](https://github.com/AI4Bharat/IndicXlit) as comparison projects. Check licence and model terms before reusing code or data.
- [Thiruppugazh song 6 and commentary](https://kaumaram.com/thiru/nnt0006_u.html) for the worked example.

## First engineering task

Settle redistribution terms for one edition and run the locale gate on local and Neon databases. Import 20 permitted songs. Label 50 queries by natural key before implementing advanced rules. Run comparison Runs A, B and C, save each missed query and its expected line, then implement the smallest shared Rust feature that addresses the most frequent failure. Use the same process to choose the next feature.

## Revision 0.2 review notes

Revision 0.1 was reviewed independently by Gemini 4 Neon and Opus 5.5, with GPT 6.3 Astra as the advisor. Opus 5.5 checked the pg_trgm and parser behaviour on a local PostgreSQL 14 cluster under `C` and macOS UTF-8 locales. glibc, as used by Neon, was not tested and is covered by the locale gate. The main changes:

| Area | Change | Raised by |
|---|---|---|
| Tamil and `pg_trgm` | Trigram indexes moved to ASCII keys. `to_tsvector` replaced by core tokens in `text[]`. Locale gate added | All three |
| Neon connections | `PREPARE` examples replaced by driver-bound statements. Transaction patterns for HTTP and WebSocket specified. Pooling, timeouts and request limits covered | Neon, Astra |
| Rules versions | `rules_versions` registry, compiled version per query, deploy overlap, Neon branch rehearsal | All three |
| Concurrency | Song revisions and `source_revision` guard on backfills | Astra |
| Schema | `editions`, `line_kind`, `song_commentary`, alias tables, `work_id`, immutable import snapshot, hashed equality index, `rules_version` inside indexes, `siglen` | All three |
| Retrieval | Roman skeleton key, Tamil typo folding, புணர்ச்சி join variants, batched variants, deterministic tie-breaking, explicit candidate budget, frequency weighting, short-query gate | All three |
| Unicode | Offset map, search normalization list, Tamil letter state machine, span units | All three |
| Binding | WASM first, Node.js runtime, determinism and volatility contracts | All three |
| Evaluation | Negative and ambiguous classes split, natural-key labels, song-family split, alias freeze, κ, paired tests, recall, false-match and parity gates, Neon latency regimes | All three |
| Milestones | Licence gate in phase 0, pgrx after the phase 4 decision gate, evaluation corpus workstream, research off the critical path | All three |

Not adopted: rewriting `$1 <<-> key` as `key <->> $1`. Both forms are equivalent and GiST-indexable, and the original keeps the query on the left as the documentation does.

Not adopted as proposed: a `line_id` tie-breaker inside the nearest-neighbour `ORDER BY`. On PostgreSQL 14 it disabled the GiST index scan. Determinism comes from over-fetching and ordering at the outer level instead.

Checked after editing: on a throwaway PostgreSQL 14 database with a `C` locale, the schema DDL and Branches A to D run as written. Plans with 22,000 rows show the composite GIN serving the `compact_ascii` LIKE, the composite GiST serving the batched nearest-neighbour search, and the hashed equality index. `show_trgm` on Tamil returned `{}`, which confirms the locale gate.

## Revision 0.3 design amendments

These amendments came from the advisor's spec-freeze reviews of `specs/` (A1, rounds 1 to 3). They are recorded in `specs/changes.md` as CR-1 to CR-4.

| # | Amendment | Reason |
|---|---|---|
| A1 | The G3 Tanglish gate now asks that at least 10 opening-line spellings from at least 5 readers have the opening line among the actual Branch C candidates (top 50) with skeleton distance ≤ 0.35. Hit@1 for those spellings becomes a G4 criterion | Hit@1 depends on ranking, which is built in phase 4 |
| A2 | G4 requires every one of these on the dev split: the lower bound of the D − C Hit@5 CI above 0 for **both** Tanglish and typo; candidate recall of at least 90% for each; a negative false-confident rate of at most 10%; opening-line Hit@1; and exact Hit@1 of 100%. A held-out test comparison runs once before release, with the project owner's recorded authorization | One combined metric could hide a regression in either class, or a flood of confident false matches |
| A3 | Version 1 ranking does not use a transliteration cost against `roman_key`. Approximate scoring uses token coverage, order, skeleton similarity and variant cost (contracts C10) | No validated cost model exists yet. It can be added in a later rules version without changing version 1 outputs |
| A4 | `tamil_letters` and `tamil_length` are `STABLE`, because they take no version argument (volatility contract) | Consistency with the contract above |
| A5 | A native `tamil_rank(plan, candidates)` SQL function is added to the pgrx API, so that Run E can rank inside PostgreSQL | Run D and Run E must be comparable end to end |
| A6 | Term statistics are computed per edition and rules version (`term_stats.edition_id`). The ubiquitous-term cutoff is `5 * df > N` | Searches run within one edition, and integer arithmetic must not depend on rounding |
| A7 | Cross-line song matches (Branch D) are verified fragment by fragment. They score 7000 when every fragment matches at the compact level, and 6000 when any fragment matched only by skeleton | Branch D previously had no defined score |
| A8 | The pooled connection uses a reader role with no access to feedback reads. Migrations run over a direct connection as the owner, and imports and backfills run over a direct connection as a writer. Application roles are created with SQL, never in the Neon console, because console-created roles join `neon_superuser` | Least privilege |
| A9 | **Deferred** and documented in `docs/operations.md`: dual-write during a rules upgrade, rollback of a partially backfilled version, and a scale experiment beyond 1 million lines | Out of scope for the first application. They are recorded so that they are not assumed to be solved |
| A10 | The evaluation target rises from 1,100 to 1,350 queries: Tanglish 300, typo 250, negative 200. Each gated class gets dev and test minima. Negative queries are their own clusters, and the opening-line family is always in dev | With 100 negative queries and a 100-query test minimum, nothing would be left for the dev gate (A1 round 2) |
| A11 | Candidate executors, not the core, build SQL parameters. This covers LIKE escaping and wrapping, and which branches run (contracts C15) | One owner for SQL text and parameters |
| A12 | A cross-line song match must use at least two lines. It is capped when every fragment is ubiquitous. A confident song with no confident line is a successful answer, and it counts as false-confident on negative queries | A single common word must not produce a confident song, and song-only answers must be measured |
| A13 | The pgrx API gains `tamil_plan_query(query, version, stats)`, so that Run E can plan, retrieve and rank entirely in PostgreSQL | Native parity for the full pipeline |


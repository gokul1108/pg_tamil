# Thiruppugazh local evaluation · 20 December 2026

All 11 previous top-five misses now rank first. Both previously failing negative controls now return no accepted songs. Among 14,473 paired cases, 14,189 of 14,203 positive cases reached the top five. There were 240 negative controls and 30 unscored ambiguous queries. The pooled score reflects the mix of synthetic queries, including cases used for tuning. All queries were generated, so these figures show regressions between versions. **They do not show how well the search serves real readers.** The separate samples below are generated checks that were not used for tuning.

## Retrieval by song

Both engines used the same 1,338 songs and 25,186 Tamil lyric lines from the generated Sabha index at `4d5bdcb`. The raw collection contains 25,226 lines. No curated aliases participated. Each result counts the first accepted song matching a target, excluding suggestions. Sabha uses merged local and compiled lyrics results with a 25-result server limit.

| Sample | Cases | pg-tamil first | pg-tamil top five | Sabha first | Sabha top five |
|---|---:|---:|---:|---:|---:|
| Tamil and Latin openings | 2,676 | 2,676 | 2,676 | 2,676 | 2,676 |
| Familiar probes | 31 | 31 | 31 | 27 | 27 |
| Two development challenge sets | 4,096 | 4,068 | 4,096 | 2,332 | 2,364 |
| Separate challenge set | 2,048 | 2,025 | 2,039 | 1,170 | 1,181 |
| Interior Tamil | 1,338 | 1,338 | 1,338 | 1,337 | 1,338 |
| Interior Latin | 1,338 | 1,337 | 1,338 | 1,337 | 1,338 |
| Interior Latin with one deletion | 1,338 | 1,333 | 1,336 | 489 | 492 |
| Different lines with one deletion | 1,338 | 1,333 | 1,335 | 510 | 511 |
| Negative controls returning songs, lower is better | 240 | 0 | 0 | 5 | 5 |

The two development sets cover 187 and 183 source songs. They gained 33 first-place and 11 top-five hits over `d3dc5f5`, with no prior first-place losses. Both supporting lines appeared for all 512 adjacent challenges. The exact distant pair appeared for 254 of 256, with earlier occurrences of repeated words cited in the other two. The third set covers 190 other source songs. All three use 16 transformations favoring distinctive words and include songs also tested by opening.

The interior check uses deterministic sampling from every song without selecting for distinctive words. It excludes opening and closing lines and requires at least seven characters. A Latin deletion removes one randomly selected letter other than the first or last letter. The second deletion check used a different source line in every song and was generated after the scoring change. It was left untuned. The first deletion check improved from 1,293 to 1,336 top-five hits. All 43 recovered cases ranked first.

Shared lines allow any exact source after case, whitespace and NFC normalization for the interior samples. For deletions the accepted songs come from the original intact line. Strict opening first place was 2,674 for each engine because songs 205 and 206 share an opening. Strict pg-tamil first-place counts for interior Tamil, Latin and the initial deletion sample were 1,332, 1,331 and 1,327.

## Residual errors

Of the 14 missed targets, eight queries produced no confident match, two ranked the target seventh or eleventh, and four returned other songs only. One target was absent from the candidate songs. The five misses from both full-line deletion sets were abstentions. The other nine arose on the separate challenge set, including three damaged mixed-script inputs and two Latin deletions. Candidate membership alone does not verify that the intended line reached ranking. All paired workers completed without errors.

## Local performance

Production Next.js on loopback and local PostgreSQL 17 in Docker. The first measured API request took 97 ms, previously 457 ms. After explicit statistics invalidation the median next service request fell from 354.62 ms to 20.15 ms over five cycles. An immediate repeat took 20.57 ms median. Live search now loads only matching statistics alongside candidate retrieval. All 64 diagnostic plans matched the full 66,809-term snapshot.

| Clients | Requests | Previous p50 / p95 in ms | Current p50 / p95 in ms |
|---:|---:|---:|---:|
| 1 | 64 | 13.01 / 53.95 | 14.78 / 56.73 |
| 4 | 32 | 15.37 / 56.78 | 18.97 / 59.88 |
| 8 | 32 | 20.17 / 54.94 | 23.28 / 60.37 |
| 16 | 32 | 31.67 / 66.66 | 39.47 / 75.97 |

All 160 requests returned HTTP 200 and all 16 boundary checks passed. Warm p95 rose by about 14% at 16 clients. That load comprised just two batches. These are local measurements on different runs, with nearest-rank percentiles. In-process Sabha timing and concurrent retrieval worker timings are excluded from the HTTP comparison.

A separate service test scheduled 560 requests at eight per second over 70 seconds across eight query types. All 560 met their expected top-five or abstention checks without errors. Median latency was 19.45 ms, p95 was 35.98 ms and the maximum was 92.37 ms. This is a paced service check across the former 60-second refresh interval. It does not measure maximum throughput.

## Next phase rehearsal

Two fresh local databases returned byte-identical reports for 50 generated queries over all 1,338 songs. Top-five source-line matches were 20 for NFC substrings, 10 for PostgreSQL simple full-text search and 39 for independent transliteration with trigram similarity. Run C uses a local 0.50 similarity cutoff. The rehearsal used proposed synthetic cases in memory. The file-based command requires approved development labels. These results do not satisfy H0, G0, G3 final or G4.

---

## Earlier run · 18 December 2026

The revised pg_tamil search recovered all 196 original top-five misses. On a separate set of 2,048 generated queries it missed 11. Use the separate sample to judge what remains difficult. The original queries informed implementation decisions.

### Retrieval

Both engines searched the same 1,338 songs and 25,186 cleaned Tamil lines from the local Sabha lyrics index. The raw 25,226-line collection includes material omitted by the index. No curated aliases were added. The comparison uses pg_tamil before CR-11 at `48d2984`, pg_tamil with CR-11, and the local Sabha checkout at `4d5bdcb`. The imported corpus digest was identical across pg_tamil runs.

| Cases | Before | Revised | Sabha |
|---|---:|---:|---:|
| Original challenges, first | 1,812 / 2,048 | 2,024 / 2,048 | 1,165 / 2,048 |
| Original challenges, top five | 1,852 / 2,048 | 2,048 / 2,048 | 1,180 / 2,048 |
| Additional challenges, first | — | 2,011 / 2,048 | 1,167 / 2,048 |
| Additional challenges, top five | — | 2,037 / 2,048 | 1,184 / 2,048 |
| Openings, accepted first | 2,676 / 2,676 | 2,676 / 2,676 | 2,676 / 2,676 |
| Familiar probes, first | 27 / 31 | 31 / 31 | 27 / 31 |
| Original controls returning songs, lower is better | 8 / 120 | 0 / 120 | 3 / 120 |
| Additional controls returning songs | — | 2 / 120 | 2 / 120 |

Each of the original 4,905 cases used the same query and accepted IDs as the first run. The 30 ambiguous cases have no correctness labels. The other 2,168 cases were added in this run. All 7,073 paired cases completed without worker errors. Rank refers to accepted song IDs from the search service, excluding suggestions. Sabha used its merged local and compiled lyrics results with a server result limit of 25. Openings shared by songs 205 and 206 count either source as correct. Strict source-song first place was 2,674 / 2,676 for both engines.

The generated sets use 16 transformations with 128 cases each, including spelling damage, script changes and line breaks. The original and additional sets cover 187 and 183 disjoint source songs respectively. Two query strings overlap between them. Both samples favor distinctive words, and all songs also appear in the opening test. These synthetic results cannot estimate real reader success or satisfy G4.

| Original challenge | Before top five | Revised top five | Revised first |
|---|---:|---:|---:|
| Joined across lines | 0 | 128 | 128 |
| Swapped Latin letters | 97 | 128 | 127 |
| Latin prefixes | 112 | 128 | 115 |
| Damaged mixed script | 115 | 128 | 128 |
| Latin deletion | 126 | 128 | 126 |
| Combined Latin damage | 127 | 128 | 120 |

No previous first-place or top-five successes dropped below their respective cutoffs. The target song reached the candidate stage in 2,048 original and 2,046 additional challenges. Top-five truncated reciprocal rank rose from 0.8925 to 0.9932 on the original set and reached 0.9872 on the additional set. Both adjacent source lines appeared in every first-place response across the two samples, with and without spaces (512 / 512). For distant fragments, 254 / 256 included the exact generated pair. In the other two the same words occurred earlier in the song and the engine cited those lines.

The 11 additional top-five misses include four combined Latin errors, three damaged mixed-script queries, two transpositions, one independent transliteration and one prefix. Four targets ranked sixth through ninth. Seven were absent from accepted songs, including two abstentions. Additional controls comprised 40 unrelated phrases and 80 constructed pairs from different songs. One of each returned results.

### Local performance

Production Next.js on loopback, Node 24.21.0, local PostgreSQL 17.12 in Docker, Apple M5 Pro. Warm client timings include HTTP through JSON receipt. Each level used the same mix as before, in synchronized batches. Percentiles use nearest rank and include failures. Worker timings are excluded. The Sabha engine runs in memory, so there is no direct HTTP speed comparison.

| Concurrent clients | Requests | Before p50 / p95 in ms | Revised p50 / p95 in ms | Before → revised HTTP 504 |
|---:|---:|---:|---:|---:|
| 1 | 64 | 287 / 334 | 13 / 54 | 0 → 0 |
| 4 | 32 | 1,065 / 1,101 | 15 / 57 | 0 → 0 |
| 8 | 32 | 2,136 / 2,153 | 20 / 55 | 0 → 0 |
| 16 | 32 | 4,221 / 4,294 | 32 / 67 | 5 → 0 |

All 160 revised requests returned HTTP 200 and all 16 input boundary checks passed. The highest load had only two batches. Sustained throughput and cloud latency remain unmeasured.

Reusing immutable statistics for 66,809 terms reduced median warm planning from 262.09 ms to 0.07 ms over 64 sequential diagnostics. Candidate SQL took 10.77 ms median and ranking took 1.31 ms. The first API request took 457 ms. Across five explicit statistics invalidations the median next service query took 355 ms, followed by 25 ms for the same warm query. The 60-second statistics cache still makes refresh latency relevant. Measure sustained traffic across those refreshes and obtain independent reader queries before making rollout decisions.

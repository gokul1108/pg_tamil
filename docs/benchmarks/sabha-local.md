# Thiruppugazh local search benchmark · 18 December 2026

The revised pg_tamil search recovered all 196 original top-five misses. On a separate set of 2,048 generated queries it missed 11. Use the separate sample to judge what remains difficult. The original queries informed implementation decisions.

## Retrieval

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

## Local performance

Production Next.js on loopback, Node 24.21.0, local PostgreSQL 17.12 in Docker, Apple M5 Pro. Warm client timings include HTTP through JSON receipt. Each level used the same mix as before, in synchronized batches. Percentiles use nearest rank and include failures. Worker timings are excluded. The Sabha engine runs in memory, so there is no direct HTTP speed comparison.

| Concurrent clients | Requests | Before p50 / p95 in ms | Revised p50 / p95 in ms | Before → revised HTTP 504 |
|---:|---:|---:|---:|---:|
| 1 | 64 | 287 / 334 | 13 / 54 | 0 → 0 |
| 4 | 32 | 1,065 / 1,101 | 15 / 57 | 0 → 0 |
| 8 | 32 | 2,136 / 2,153 | 20 / 55 | 0 → 0 |
| 16 | 32 | 4,221 / 4,294 | 32 / 67 | 5 → 0 |

All 160 revised requests returned HTTP 200 and all 16 input boundary checks passed. The highest load had only two batches. Sustained throughput and cloud latency remain unmeasured.

Reusing immutable statistics for 66,809 terms reduced median warm planning from 262.09 ms to 0.07 ms over 64 sequential diagnostics. Candidate SQL took 10.77 ms median and ranking took 1.31 ms. The first API request took 457 ms. Across five explicit statistics invalidations the median next service query took 355 ms, followed by 25 ms for the same warm query. The 60-second statistics cache still makes refresh latency relevant. Measure sustained traffic across those refreshes and obtain independent reader queries before making rollout decisions.

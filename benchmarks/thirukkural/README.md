# Thirukkural benchmark

This checks pg_tamil on a text that nobody tuned it for: the 1,330 kurals, two lines each. It needs only this repository, after the [development setup](../../README.md#development).

```sh
pnpm db:up
export DATABASE_URL=postgres://pgtamil:pgtamil@localhost:54317/pgtamil # local throwaway credential
pnpm bench:kural --out tmp/kural.md
```

It takes about a minute. With `PG_TAMIL_PGRX_URL` set ([how](../../docs/en/benchmarks.md)) it also compares the PostgreSQL extension with the application, which adds about 40 seconds.

## Result on 22 December 2026

From the [full report](reports/2026-12-22.md):

| Query | Queries | Right answer first |
|---|---:|---:|
| Tamil: full lines, two words, no spaces, or one confused letter | 800 | 99.0% to 100% |
| Tamil: the whole kural | 200 | 100% |
| Tanglish: one line | 400 | 98.5% |
| Tanglish: the first two words | 200 | 99.0% |
| Tanglish: one line with a typing mistake | 200 | 94.5% |
| **Tanglish: the whole kural** | 200 | **76.5%** |

For 400 lines of another work, pg_tamil gave 2 confident answers. Both are wrong, and both are for Tanglish queries.

**The weak point is a whole kural in Tanglish.** pg_tamil gave no confident answer for 47 of 200. The report's follow-up shows that the right kural was among the fetched lines all 47 times, and that for 44 of them each line finds the kural when searched alone. Writing `i` as `y` where it stands for ய் (`poiyaamai` to `poyyaamai`) recovers 13. pg_tamil has not been changed in response. Tuning on these queries would stop them from being a fair test.

The extension gave the same response as the application for all 2,400 queries.

## What it does not show

- **These are not queries typed by readers.** A script picks lines and makes the mistakes. They do not count towards gate G4.
- The Tanglish spellings come from another project, so pg_tamil did not write its own test. But they follow one regular system (`Akara Mudhala Ezhuththellaam Aadhi`). Real readers vary more.
- The Tanglish lines of the other work have no independent spelling, so pg_tamil's own rules spell them.
- Tamil queries come from the same text that is searched, apart from the set with a confused letter.

## How right answers are decided

- Twenty second lines occur in two kurals. Both count as right.
- A two-word phrase is right in every line where it starts at the start of a word, whatever its spacing.
- The other project always breaks a kural after its fourth word, and Project Madurai sometimes breaks it elsewhere. A kural gives Tanglish line queries only if both editions have the same number of words on each line and at most a quarter of the consonants differ. Whole kurals need the same for the couplet as a whole. This check uses none of pg_tamil's rules or results ([align.ts](src/align.ts)). It keeps 2,478 of 2,660 lines and 1,291 of 1,330 kurals.

## Sources

| File | Origin | Terms |
|---|---|---|
| `source/pmuni0001.html` | [Project Madurai, Thirukkural](https://www.projectmadurai.org/pm_etexts/utf8/pmuni0001.html), prepared by K. Kalyanasundaram. Unchanged | See below |
| `source/pmuni0016.html` | [Project Madurai, Nālaṭiyār](https://www.projectmadurai.org/pm_etexts/utf8/pmuni0016.html), contributed by Vidya Pattabiraman. Unchanged | See below |
| `source/romanised.tsv` | The two transliteration fields of [tk120404/thirukkural](https://github.com/tk120404/thirukkural) at `cf3ff6c`. Its modern commentaries and translations are not copied | Apache-2.0 |

[Project Madurai](https://www.projectmadurai.org/) permits others to distribute its texts if the header page and credits stay intact. It also asks people to contact its coordinators before distributing them online. **That contact has not been made yet.**

The Thirukkural page has about 20 damaged words, such as `வான்உநற்யும்` for `வான்உறையும்` in kural 50. They are searched as printed. The page also misprints a few kural numbers, so the order gives the number.

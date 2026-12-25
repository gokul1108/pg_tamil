# Thirukkural benchmark

This checks pg_tamil on a second text besides the songs it was built for: the 1,330 kurals, two lines each. One ranking rule, [CR-15](../../specs/changes.md), was developed with it. It needs only this repository, after the [development setup](../../README.md#development).

```sh
pnpm db:up
export DATABASE_URL=postgres://pgtamil:pgtamil@localhost:54317/pgtamil # local throwaway credential
pnpm bench:kural --out tmp/kural.md
```

It takes about a minute and a half. `--round 2`, `3` and so on use other queries. No set repeats one of its own queries from an earlier round, but a kural can return in another set or with other mistakes. With `PG_TAMIL_PGRX_URL` set ([how](../../docs/en/benchmarks.md)) it also measures [search in plain SQL](../../examples/sql/README.md) and compares the PostgreSQL extension with the application. That adds about a minute and a half.

## Compared with other ways to search, 25 December 2026

Right answers in first place, on the queries of round 3 ([full report](reports/2026-12-25-round-3.md)):

| Query | Queries | Transliteration + `pg_trgm` | pg_tamil in the app | pg_tamil in plain SQL |
|---|---:|---:|---:|---:|
| Tanglish: one line | 400 | 92.5% | 99.8% | 99.8% |
| Tanglish: the first two words | 200 | 92.0% | 99.5% | 99.5% |
| Tanglish: one line with a typing mistake | 200 | 83.0% | 95.0% | 95.0% |
| Tanglish: the whole kural | 200 | 97.0% | 100% | 100% |
| Tanglish: the whole kural with two typing mistakes | 200 | 88.0% | 98.0% | 98.0% |
| *Two mixed kurals: wrong answers, lower is better* | 200 | 43.5% | 0% | 0% |

- PostgreSQL's substring and full-text search find no Tanglish at all.
- [Plain SQL](../../examples/sql/README.md) gave exactly the app's answer for all 3,000 queries.
- **This corrects the reports of 22 December.** There the other ways of searching saw only single lines, so a whole kural had no fair comparison: transliteration got 51.5% and 29.5% where it now gets 97.0% and 88.0%. pg_tamil's own figures have not changed.

## Result on 22 December 2026

Round 1 found a weak point: pg_tamil gave no confident answer to 47 of 200 whole kurals in Tanglish. Ranking was then changed ([CR-15](../../specs/changes.md)). Round 3 compares the version before the change with the final one on the same queries.

| Query | Queries | [Before](reports/2026-12-22-round-3-before-cr15.md) | [After](reports/2026-12-22-round-3.md) |
|---|---:|---:|---:|
| Tamil: full lines, two words, or no spaces | 600 | 100% | 100% |
| Tamil: one confused letter | 200 | 99.5% | 99.5% |
| Tamil: the whole kural | 200 | 100% | 100% |
| Tanglish: one line | 400 | 99.8% | 99.8% |
| Tanglish: the first two words | 200 | 99.5% | 99.5% |
| Tanglish: one line with a typing mistake | 200 | 95.0% | 95.0% |
| **Tanglish: the whole kural** | 200 | 87.0% | **100%** |
| **Tanglish: the whole kural with two typing mistakes** | 200 | 6.0% | **98.0%** |

The figures are right answers in first place. For 800 queries with no right answer, both versions gave the same single confident answer, which is wrong. 600 of them come from another work, and 200 join the first line of one kural to the second line of another. The time per search did not change measurably. With the same lines to rank, the extension gave the same response as the application for all 3,000 queries.

Earlier reports:

- [Round 1](reports/2026-12-22.md) is from before the change, and its queries were used to develop it.
- Round 2 compares [before](reports/2026-12-22-round-2-before-cr15.md) with a [first version](reports/2026-12-22-round-2.md) of the change, which the review then tightened. Whole kurals rose from 77.0% to 99.0% there.

## Ask real readers

**Prepared, not started.** The figures above come from a script. This study asks people instead: 15 readers give about 200 searches.

1. **First,** let a Tamil reader check the wording of the form. Its verses come from a copy with an [open licence](#sources), so no permission is needed.
2. **Make the form.** It is one HTML file that works offline on a phone or a computer:

   ```sh
   pnpm study:form --out tmp/reader-form.html
   ```

3. **From here until the score, do not change the search.**
4. **Send the form to readers.** It takes about 10 minutes and asks for 14 searches:

   | Searches | What the reader does |
   |---:|---|
   | 3 | Remembers a kural and searches for it |
   | 8 | Reads a kural in Tamil script, hides it, and searches for it from memory |
   | 3 | Searches for a few words of another song or poem, which must not be found |

   The form asks for consent to publish and never asks for a name. It sends nothing: the reader saves a file and gives it to you. Answers survive a reload but not closing the page. Each reader needs a new tab. The form shows no kural in Latin letters, so please do not suggest a spelling either. For someone who does not read Tamil script, read the kural aloud.
5. **Collect the files in one folder,** outside this repository, and keep a copy of the originals. Then tidy them with a plain text editor. A spreadsheet can change dates and letters.
   - Where a reader wrote the first words of a kural in `note`, fill in its number in `kural`.
   - Remove rows with anything personal, and a search for "another song" that does come from the Thirukkural.
   - Change nothing else. Write what you removed or changed, and why, in `removed.txt` in the same folder. If nothing, write `nothing`.
6. **Freeze the answers.** This checks every row, then records the files and the version of the search:

   ```sh
   pnpm study:freeze <folder>
   ```

   It prints a checksum. Publish that before you score, for example in a GitHub issue. Then anyone can check later that the answers were not changed to suit the result.
7. **Score them once,** after the [development setup](../../README.md#development):

   ```sh
   pnpm study:score <folder>
   ```

   It writes `report.md` into the folder. It refuses if an answer or the search has changed since the freeze, or if a report exists.
8. **Publish that first result, good or bad,** with the files, `removed.txt` and `frozen.json`. After that the searches may be used to improve pg_tamil, so a later claim needs new readers.

The report shows pg_tamil next to the other ways of searching, every miss, each reader, and how many searches used only part of a kural. With 15 readers it gives a rough picture: one person's habits can move it by several points. It does not count towards gate G4, which needs searches that two people have checked.

## What it does not show

- **Round 3 is not an untouched test of whole kurals.** Its queries are new. But totals over nearly all Tanglish kurals were seen while CR-15 was developed.
- **These are not queries typed by readers.** A script picks lines and makes the mistakes. They do not count towards gate G4.
- The Tanglish spellings come from another project, so pg_tamil did not write its own test. But they follow one regular system (`Akara Mudhala Ezhuththellaam Aadhi`). Real readers vary more.
- The Tanglish lines of the other work have no independent spelling, so pg_tamil's own rules spell them. Two "neighbouring" lines can have a damaged line between them that was left out.
- Tamil queries come from the same text that is searched, apart from the set with a confused letter.

## How right answers are decided

- Twenty second lines occur in two kurals. Both count as right.
- A two-word phrase is right in every line where it starts at the start of a word, whatever its spacing.
- The other project always breaks a kural after its fourth word, and Project Madurai sometimes breaks it elsewhere. A kural gives Tanglish line queries only if both editions have the same number of words on each line and at most a quarter of the consonants differ. Whole kurals need the same for the couplet as a whole. This check uses none of pg_tamil's rules or results ([align.ts](src/align.ts)). It keeps 2,496 of 2,660 lines (2,478 different ones) and 1,291 of 1,330 kurals.

## Sources

| File | Origin | Terms |
|---|---|---|
| `source/pmuni0001.html` | [Project Madurai, Thirukkural](https://www.projectmadurai.org/pm_etexts/utf8/pmuni0001.html), prepared by K. Kalyanasundaram. Unchanged | See below |
| `source/pmuni0016.html` | [Project Madurai, Nālaṭiyār](https://www.projectmadurai.org/pm_etexts/utf8/pmuni0016.html), contributed by Vidya Pattabiraman. Unchanged | See below |
| `source/romanised.tsv` | The two transliteration fields of [tk120404/thirukkural](https://github.com/tk120404/thirukkural) at `cf3ff6c`. Its modern commentaries and translations are not copied | Apache-2.0 |
| `source/tamil.tsv` | The two Tamil lines of each kural, from the same place. Only the reader form shows them | Apache-2.0 |

[Project Madurai](https://www.projectmadurai.org/) permits others to distribute its texts if the header page and credits stay intact. It also asks people to contact its coordinators before distributing them online. **That contact has not been made yet.** Its [FAQ](https://www.projectmadurai.org/faq.html#1.6) also says that the texts belong to everyone and have no single owner.

The two Tamil copies of the Thirukkural are not independent. 1,238 of 1,330 kurals are the same word for word, and some misprints are the same too. The project behind `tamil.tsv` does not say where its text comes from. The benchmark still searches Project Madurai's copy, so its figures do not change. The form shows the 1,260 kurals that passed the check for damaged words.

The Thirukkural page has about 20 damaged words, such as `வான்உநற்யும்` for `வான்உறையும்` in kural 50. They are searched as printed. The page also misprints a few kural numbers, so the order gives the number.

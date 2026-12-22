# Thirukkural benchmark

This checks pg_tamil on a text that nobody tuned it for: the 1,330 kurals, two lines each. It needs only this repository and the local PostgreSQL.

```sh
pnpm db:up
export DATABASE_URL=postgres://pgtamil:pgtamil@localhost:54317/pgtamil # local throwaway credential
pnpm bench:kural --out tmp/kural.md
```

It takes about a minute. Latest report: [22 December 2026](reports/2026-12-22.md).

## Result on 22 December 2026

| Query | Queries | Right answer first |
|---|---:|---:|
| Tamil: full lines, two words, no spaces, or one confused letter | 800 | 99.0% to 100% |
| Tamil: the whole kural | 200 | 100% |
| Tanglish: one line | 400 | 99.0% |
| Tanglish: the first two words | 200 | 98.5% |
| Tanglish: one line with a typing mistake | 200 | 94.5% |
| **Tanglish: the whole kural** | 200 | **77.5%** |
| A line from another work, where any confident answer is wrong | 400 | No wrong answers |

**The weak point is a whole kural in Tanglish.** pg_tamil gave no confident answer for 45 of 200. It had fetched the right kural every time and then rejected it. For 43 of the 45, each line is found when typed alone. Respelling `i` as `y` where it stands for ய் (`poiyaamai` to `poyyaamai`) recovers 21 of them. pg_tamil has not been changed in response. Tuning on these queries would stop them from being a fair test.

The extension gave the same answer as the application on all 2,400 queries (PostgreSQL 17.12, one check, not part of the command above).

## What it does not show

- **These are not queries typed by readers.** A script picks lines and makes the mistakes. They do not count towards gate G4.
- The Tanglish spellings come from another project, so pg_tamil did not write its own test. But they follow one regular system (`Akara Mudhala Ezhuththellaam Aadhi`). Real readers vary more.
- The Tanglish lines from the other work are spelled with pg_tamil's own rules. That is the harder case for pg_tamil.
- Tamil queries come from the same text that is searched, apart from the set with a confused letter.

## Sources

| File | Origin | Terms |
|---|---|---|
| `source/pmuni0001.html` | [Project Madurai, Thirukkural](https://www.projectmadurai.org/pm_etexts/utf8/pmuni0001.html), unchanged, SHA-256 `9de270a3…e2ede32` | Free to distribute with its header page kept intact |
| `source/romanised.tsv` | The two transliteration fields of [tk120404/thirukkural](https://github.com/tk120404/thirukkural) at `cf3ff6c`. Its modern commentaries and translations are not copied | Apache-2.0 |
| `source/other-verse.txt` | 200 lines of the Nālaṭiyār, sampled from [Project Madurai](https://www.projectmadurai.org/pm_etexts/utf8/pmuni0016.html), with punctuation removed | An ancient work |

The Project Madurai page has about 20 damaged words, such as `வான்உநற்யும்` for `வான்உறையும்` in kural 50. They are searched as printed. The page also misprints a few kural numbers, so the order gives the number. Twenty second lines occur in two kurals, and both count as right.

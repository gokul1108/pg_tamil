# Corrections

[தமிழ்](../ta/corrections.md) · **English** · [Guide](README.md)

You do not need to program to improve the search. Reports from people who know the songs are what it needs most. Open an issue at <https://github.com/gokul1108/pg_tamil/issues>.

## What to send

1. What you typed, exactly.
2. The line you expected, with its song number. **Quote at most two lines of a song.** The rights to a whole song text may not be ours to share.
3. What you got: another line, or nothing.
4. Why your spelling is reasonable. For example, "this is how it is sung" or "my school wrote ழ as zh".

If the problem is a rule, add examples from two or more different songs.

Issues are public. Leave out anything personal.

## What happens to it

| The problem | The fix | Who decides |
|---|---|---|
| A mistake in the text of an edition | The text is corrected and its keys are rebuilt | The maintainer of the edition, against the printed source |
| A spelling that people use for one line only | An **alias** for that line. The app has a review page for proposing and approving one | A reviewer who reads Tamil |
| A spelling habit that applies to all Tamil text | A new **rule** | The project owner, with a Tamil reader |
| A wrong result with no clear cause | With your permission, it can become a development test, so that a later change does not repeat it. It is never used for the final evaluation, because it is public | Two reviewers who do not see each other's answer |

The Correct and Wrong buttons in the app save your search, the line and the time for later review. They do not change the search. Whoever runs the app decides how long to keep this ([notes for them](../operations.md#reader-feedback-and-privacy)).

## Why rules change slowly

The spelling rules in version 1 are frozen, because people store and index their results. (How matches are ranked can still change until the first release.) A new rule therefore needs a new rules version, and:

- examples from more than one song or work;
- queries that must **not** match because of it, since a rule that finds more also confuses more. For example, பல்லி may appear as a near match for பள்ளி, but a line with பள்ளி itself must come first;
- expected results written by hand from the rule, not copied from the program;
- a change request in [specs/changes.md](../../specs/changes.md).

A rule never names a particular song. That is what aliases are for.

## Checking it yourself

With the [SQL functions](sql-functions.md) you can see what the search makes of a spelling:

```sql
SELECT * FROM tamil_candidates('your spelling', 'literature', 1);
SELECT tamil_explain_match('the line', 'your spelling', 'literature', 1);
```

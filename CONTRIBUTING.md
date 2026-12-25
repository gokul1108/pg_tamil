# Contributing

You do not need to program to help. What this project lacks most is people who read Tamil.

## Without programming

| You can | How |
|---|---|
| Report a search that went wrong | [Corrections](docs/en/corrections.md) · [திருத்தங்கள்](docs/ta/corrections.md) |
| Type a few searches for the reader study | It is prepared but has not started. [What it asks](benchmarks/thirukkural/README.md#ask-real-readers) |
| Check the Tamil guide | [docs/ta](docs/ta/README.md) is a draft. Open an issue with the sentence and your wording |

[Issues](https://github.com/gokul1108/pg_tamil/issues) are public. Leave out personal details, and quote at most two lines of a song.

## With code

1. Do the [development setup](README.md#development).
2. For anything larger than a small fix, open an issue first.
3. Write a test that fails without your change.
4. Run the checks for the part you changed:

| Part | Checks |
|---|---|
| Rust | `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace` |
| WASM, app, importer, benchmarks | `wasm-pack build bindings/wasm --target nodejs --release`, then `pnpm -r test` |
| Search page | `pnpm --filter @pg-tamil/app build`, then `pnpm --filter @pg-tamil/app test:e2e` |
| Extension | `scripts/pgrx.sh 17` (also `16` and `18`). It needs only Docker |

CI runs all of them on a pull request, except when only Markdown changed.

## Rules that are easy to miss

- **The keys of rules version 1 do not change.** People store and index them. A new spelling rule needs a new version ([why](docs/en/corrections.md#why-rules-change-slowly)). Ranking can still change until the first release, with a change request.
- **Expected results are written by hand** from the rule in [specs/contracts.md](specs/contracts.md), never copied from the program.
- **A change of behaviour needs a change request** in [specs/changes.md](specs/changes.md).
- **Do not add song texts, dictionaries or people's searches** unless you may publish them. [Rights so far](docs/licences.md).
- No passwords, keys or connection URLs. Those in `docker/` are throwaways for local use.

Your contribution is published under the project's [Apache-2.0](LICENSE) licence.

## Where things are

The [README](README.md#layout) lists the folders. `specs/` and `docs/gates/` are the project's own records of decisions and tests. You do not need them for a small fix.

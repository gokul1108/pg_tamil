# Licence and security audit

22 December 2026, for the branch `phase6/native-extension`. This is an engineering check, not legal advice. **It is not complete:** the owner still has to settle the open rows below.

## Who may use what

| Material | In this repository | Rights | State |
|---|---|---|---|
| Code | All of it | [Apache-2.0](../LICENSE) | Settled |
| Code ported from PostgreSQL | `crates/pg-tamil/src/trgm.rs`, from `pg_trgm` | PostgreSQL Licence. Its notice is in [NOTICE](../NOTICE) | Settled |
| Search rules | `resources/rules/v1`, written for this project | Apache-2.0 | Settled |
| Test fixtures | Written by hand for this project. Synthetic lines are marked | Apache-2.0, except the next row | Settled |
| Lyric text | Two real lines of one song, in the sample editions and quoted in tests and documents | The verse is centuries old. An edition's text, line breaks and corrections may still be protected | **Open: H0** |
| The full song corpus | Not included. Local tests used a private copy | Not settled. Do not publish it, its search keys or its queries | **Open: H0** |
| Commentary | None. The database has a table for it, which search never reads and the reader role cannot read | Needs its own permission for each author | Nothing to settle yet |
| Dictionaries | None | Check the terms before adding one | Nothing to settle yet |
| Labels and reader spellings | None. The submission form is empty | Readers must agree to publication before their spellings are committed | **Open: Q.1** |
| Benchmark reports | Totals and timings, without lyrics | Apache-2.0 | Settled |
| Font | Noto Sans Tamil, bundled into the app at build time from its npm package | SIL OFL 1.1. Keep its licence with any copy of the built app | Settled for source |

Every edition has a `licence_terms` field, and the importer stores it with the songs. The sample says that it is a test fixture.

## Dependencies

`cargo deny check` passes for both Rust lockfiles: no known advisory, no unknown source, and only permissive licences ([deny.toml](../deny.toml)). CI repeats it on every push. `r-efi` also offers the LGPL, and we use it under MIT.

For npm, production packages are MIT, ISC, BSD-3-Clause or Apache-2.0, with these exceptions:

| Package | Licence | Effect |
|---|---|---|
| `@img/sharp-libvips-*` | LGPL-3.0-or-later | Next.js installs it for image resizing, which the app does not use. An image that contains it must include its licence |
| `caniuse-lite` | CC-BY-4.0 | Build data. Needs attribution if redistributed |
| `@fontsource-variable/noto-sans-tamil` | OFL-1.1 | See the font row above |

`pnpm audit --prod` reports one problem, *SQL Injection in sql* (GHSA-8f93-rv4p-x4jw). **It is a false alarm.** The advisory is about an npm package named `sql`. We do not use that package: the audit confuses it with our own folder `sql/`.

This project publishes source only. **Before publishing a binary or a Docker image**, add the licence texts of everything inside it.

## Security

| Check | Result |
|---|---|
| Secrets in the files and the full Git history | None found. The scan looked for Neon, GitHub, AWS and OpenAI-style keys, private keys and connection URLs. The only passwords are placeholders in tests and the local throwaway `pgtamil` and `example-*` |
| `.env` files in the history | None |
| Secrets in reports | None. Reports never print connection URLs |
| Query length | 200 characters, checked in the API and again in the core |
| Line and song length | 4,096 and 65,536 bytes, checked in the core |
| Extension arguments | Every SQL function has an upper size, and ranking can be cancelled |
| Feedback body | 16 KiB |
| Rate limit | 30 requests a minute per address for search, and 30 for feedback. It counts per process and trusts the last `X-Forwarded-For` entry, so the proxy in front must set that. `/api/analyze` has no limit: it uses no database and accepts 200 characters |
| Time limit | 3 seconds per search. PostgreSQL stops the reader after 2 |
| Reader role | Reads the search tables and adds feedback. It cannot read feedback or commentary, or change a song. Tested |
| Writer role | Not given to the public app. Tested |
| Alias administration | Off unless `ADMIN_TOKEN` is set |
| Local databases | `docker/compose.yml` and the example publish ports on 127.0.0.1 only |

## Still to do before release

1. The owner settles H0: the licence for the text of the pilot edition.
2. Readers who send spellings agree to their publication.
3. The advisor and the owner sign this audit as part of gate G8.

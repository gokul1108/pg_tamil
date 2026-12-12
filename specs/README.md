# pg_tamil specs

The implementation specs for pg_tamil, written to be executed by a team of agents running different models.

| File | What it is | Who reads it |
|---|---|---|
| [`../pg_tamil-architecture-plan.md`](../pg_tamil-architecture-plan.md) | Design and rationale (revision 0.3) | Everyone, as background |
| [`contracts.md`](contracts.md) | **Normative** interfaces C1–C18: limits, normalization, letters, spans, key encodings, query plan, ranking, API, schema deltas, candidate SQL, fixture formats, wire examples | Every implementer, reviewer and test author |
| [`phases.md`](phases.md) | **The phases file.** Every task with its owner, dependencies, files, interfaces, tests-first steps, verify commands and gate evidence | Orchestrator; each implementer reads its own task |
| [`orchestration.md`](orchestration.md) | Agent roster, lanes and file ownership, task lifecycle, dispatch waves, gates, escalation, prompt templates | Orchestrator, advisor |
| [`changes.md`](changes.md) | Change requests against `contracts.md` | Orchestrator, advisor |
| [`reference/keys_oracle.py`](reference/keys_oracle.py) | Independent Python oracle for C5–C8 (keys and query variants), for golden values. Run it with `--plan` for C8, or `--plan-tokens` to include per-variant tokens | Test authors, reviewers |

## Team

| Role | Model |
|---|---|
| Orchestrator | Opus 5.5 (main session) |
| Advisor | GPT 6.3 Astra |
| Implementers | Opus 5.5 |
| Reviewer and independent test author | Gemini 4 Neon |
| Licences, credentials, readers, gate sign-off | Project owner |

## Reading order for a new agent

1. The task brief in `phases.md`, together with its "Global constraints" section.
2. The `contracts.md` sections the task cites.
3. The plan sections the task cites, for background.

Check golden values with `python3 -I specs/reference/keys_oracle.py "<tamil or tanglish>"`.

# Pakistan Regulatory Registry · PK-001

**Synthetic demo.** All regulatory entries, Gazette citations, institutional accounts, and fee figures in this directory are fictional training fixtures.

Reference national regulatory register modeled on Board of Investment tender `PK-BOI-542104-GO-RFP` (World Bank DEEP). It runs on the exact same unmodified **Registry Session**, **Base Registry Engine (BReg)**, **Registry Casework**, and **Registry Evidence** runtime binaries as [`nairobi-ke-015`](../nairobi-ke-015/README.md), changing only declarative configuration and thin service code.

## Key files

| Path                                                                                                     | Purpose                                                                                                                                                                          |
| -------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`service.yaml`](service.yaml)                                                                           | Assembles BReg, Casework, Evidence, Session, institutional roles, and four scoped functions.                                                                                     |
| [`session.yaml`](session.yaml)                                                                           | Configures sign-in doors and jurisdiction claims (`PK-ICT`, `PK-PB`) for partners, editors, reviewers, and validators.                                                           |
| [`registry/registry.yaml`](registry/registry.yaml)                                                       | Defines the `requirement` record type, unpublished draft concealment (`404`), jurisdiction row boundaries, and proposal-required amendments.                                     |
| [`registry/plans/correct-published-requirement.rhai`](registry/plans/correct-published-requirement.rhai) | Enforces non-blank Gazette citations and sequential edition increments (`current_edition + 1`).                                                                                  |
| [`casework/casework.yaml`](casework/casework.yaml)                                                       | Two-stage approval (`technical-review` followed by `aktu-validation`) with `excludeInitiator: true` and `excludePreviousStageReviewers: true`.                                   |
| [`evidence/project/evidence.yaml`](evidence/project/evidence.yaml)                                       | Signed `ES256` assertion proving the currently published edition of a regulatory requirement.                                                                                    |
| [`functions/`](functions)                                                                                | Scoped TypeScript handlers for catalog listing, CSV/JSON export, signed edition verification, and validation claim conflict mapping (`409`).                                     |
| [`web/`](web)                                                                                            | Thin browser pages for the partner catalog (`index.html`), department editor (`editor.html`), technical review desk (`review.html`), and AKTU validation desk (`validate.html`). |

## Run locally

From the repository root:

```sh
"$PWD/scripts/start-pakistan.sh"
```

See the root [`README.md`](../../README.md) for prerequisites and the four-step browser walkthrough, and [`docs/rfp-scope-matrix.md`](../../docs/rfp-scope-matrix.md) for clause-by-clause tender coverage.

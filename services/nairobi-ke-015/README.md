# Nairobi LiquorPay · KE-015

**Synthetic demo.** All establishments, identities, KRA PINs, clearance references, and KES payment receipts in this directory are fictional training fixtures.

Reference municipal business-permit service modeled on Nairobi City County tender `NCC/ADCLB/T/002/2024-2025` (including Addendum 1). It wires **Registry Session**, **Base Registry Engine (BReg)**, **Registry Casework**, and **Registry Evidence** alongside a local eSignet OIDC stand-in and the GovStack-aligned [P2G payment simulator](../../mocks/payment-simulator/README.md).

## Key files

| Path                                                               | Purpose                                                                                                                                                     |
| ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`service.yaml`](service.yaml)                                     | Assembles BReg, Casework, Evidence, Session, the `payment-gateway` TCP seam, caller roles, and five scoped functions.                                       |
| [`session.yaml`](session.yaml)                                     | Configures OIDC sign-in doors for applicants (`esignet-applicant`), sub-county officers, compliance revokers, and inspectors.                               |
| [`registry/registry.yaml`](registry/registry.yaml)                 | Defines `permit` and `fee-bill` record types, `restricted` PII fields, caller `sub` and `registry_office` row boundaries, and actions.                      |
| [`registry/plans/`](registry/plans)                                | Rhai plans for authoritative category tariff assessment and atomic receipt + permit issuance.                                                               |
| [`casework/casework.yaml`](casework/casework.yaml)                 | Sub-county premises inspection queue, live BReg review context contract, and decision outcomes.                                                             |
| [`evidence/project/evidence.yaml`](evidence/project/evidence.yaml) | Minimized `ES256` permit-status assertion that omits six restricted applicant PII fields.                                                                   |
| [`functions/`](functions)                                          | Scoped TypeScript handlers for application submission, P2G checkout start/confirmation, dashboard reads, and QR verification.                               |
| [`web/`](web)                                                      | Thin browser pages for the applicant portal (`index.html`), officer desk (`review.html`), compliance desk (`revoke.html`), and QR verifier (`verify.html`). |

## Run locally

From the repository root:

```sh
"$PWD/scripts/start-nairobi.sh"
```

See the root [`README.md`](../../README.md) for prerequisites and the four-step browser walkthrough, and [`docs/rfp-scope-matrix.md`](../../docs/rfp-scope-matrix.md) for clause-by-clause tender coverage.

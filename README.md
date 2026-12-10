# Building Digital Systems for Government

Reference projects for the 10 December 2026 System Integrator session.

**Synthetic demo.** The people, sample records, fees, references, and payment receipts are for training. No real money moves. The examples make no claim of government affiliation or current legal requirements.

Two services use the same Registry Stack binaries. [Nairobi LiquorPay](services/nairobi-ke-015) follows an applicant from a liquor permit review to a synthetic fee payment and a signed permit status. [Pakistan Regulatory Registry](services/pakistan-pk-001) lets a delivery partner read published requirements while a proposed change goes through two independent approvals.

Start with each service's `service.yaml` to see its Registry Stack products, roles, and functions.

![Two reference services wired on the same unmodified modules](docs/diagrams/two-services-shared-modules.svg)

## Explore the code (5-minute tour)

| What to inspect                                                   | Files                                                                                                                                                                                                                                                              |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Service assembly, caller roles, and least-privilege functions     | [`services/nairobi-ke-015/service.yaml`](services/nairobi-ke-015/service.yaml) · [`services/pakistan-pk-001/service.yaml`](services/pakistan-pk-001/service.yaml)                                                                                                  |
| Schemas, `restricted` PII, and `404` row boundaries               | [`services/nairobi-ke-015/registry/registry.yaml`](services/nairobi-ke-015/registry/registry.yaml) · [`services/pakistan-pk-001/registry/registry.yaml`](services/pakistan-pk-001/registry/registry.yaml)                                                          |
| Authoritative tariff calculation and atomic permit issuance       | [`assess-authoritative-tariff.rhai`](services/nairobi-ke-015/registry/plans/assess-authoritative-tariff.rhai) · [`issue-paid-permit.rhai`](services/nairobi-ke-015/registry/plans/issue-paid-permit.rhai)                                                          |
| Review queues, statutory SLAs, and two-stage separation of duties | [`services/pakistan-pk-001/casework/casework.yaml`](services/pakistan-pk-001/casework/casework.yaml) · [`services/nairobi-ke-015/casework/casework.yaml`](services/nairobi-ke-015/casework/casework.yaml)                                                          |
| Server-side P2G payment check and `ES256` signed proofs           | [`confirm-fee-payment/handler.ts`](services/nairobi-ke-015/functions/confirm-fee-payment/handler.ts) · [`verify-permit-qr/handler.ts`](services/nairobi-ke-015/functions/verify-permit-qr/handler.ts) · [`support/verify-evidence.ts`](support/verify-evidence.ts) |
| Local GovStack P2G fee-collection simulator                       | [`mocks/payment-simulator/README.md`](mocks/payment-simulator/README.md) · [`mocks/payment-simulator/P2G-SPEC.md`](mocks/payment-simulator/P2G-SPEC.md)                                                                                                            |

## Runtime architecture

`rstack dev` runs the four shared modules against isolated PostgreSQL state while `dev.yaml` binds OIDC sign-in and the TCP payment rail to local loopback stand-ins. See [docs/architecture.md](docs/architecture.md) for trust boundaries and deployment seams.

![Runtime architecture and external DPI seams](docs/diagrams/runtime-architecture.svg)

## Run locally

Install Node.js 24, Docker, uv, Python 3.11–3.14, curl, Git, and jq. Install [Registry Stack v0.56.1](https://github.com/registrystack/registry-stack/releases/tag/v0.56.1) and the four components below (see [release verification](https://github.com/registrystack/registry-stack/blob/v0.56.1/release/VERIFY.md) and the [installation guide](https://docs.registrystack.org/tutorials/first-breg/#install-registry-stack)). The exact public SDK pin is in [package.json](package.json). The first run downloads the npm and Python dependencies and the dev runner's PostgreSQL image.

```sh
curl -fsSLO https://github.com/registrystack/registry-stack/releases/download/v0.56.1/rstack-v0.56.1-install.sh
bash rstack-v0.56.1-install.sh breg casework evidence session
export PATH="$HOME/.local/bin:$PATH"
```

From this checkout's root, start either or both services.

```sh
"$PWD/scripts/start-nairobi.sh"
"$PWD/scripts/start-pakistan.sh"
```

Open the reported application address. Nairobi also lists its Session sign-in links. Repeat a start command to see the running service's address. The scripts store local state in the ignored `.runtime/` directory. Synthetic sign-in, signing, and payment credentials use owner-only local files.

## Try the two journeys

### Nairobi LiquorPay · KE-015

1. Use the eSignet applicant stand-in and select **applicant-one**. Inspect the existing permits and submit a new application for Westlands.
2. Sign in at the officer desk as **westlands-reviewer**. Open the application, complete the four inspection checks, and approve it for payment.
3. Return as the applicant and open the hosted checkout. Try **Decline** or **Cancel**, then retry and select **Pay**. The portal checks the payment with the simulator and shows a receipt and permit card.
4. Follow the card's QR link and choose the synthetic inspector. Verify the signed status. Sign in separately as **compliance-revoker** to record a reason and revoke the permit. Refresh the verifier to see the signed revocation.

### Pakistan Regulatory Registry · PK-001

1. Open the catalog as the synthetic delivery partner. Filter by jurisdiction, instrument or sector, download CSV or JSON, and verify a signed edition.
2. As **editor**, propose an amendment and include a Gazette citation. Open the same requirement as the partner to see the currently published edition.
3. Approve the technical review as **reviewer**. Try the validation desk as that same reviewer to see the separation-of-duties refusal.
4. Approve as **validator**. Return to the catalog to verify the replacement edition.

## Verify and stop

Install ShellCheck and shfmt for script checks. Install Chromium once using the pinned Playwright package. Stop the interactive demo to free the payment simulator's port. The suite creates its own development state and prints the command receipts and results.

```sh
npm ci --prefix "$PWD" --ignore-scripts
npm exec --prefix "$PWD" -- playwright install chromium
# On minimal Linux machines without desktop browser libraries, also run:
# sudo npm exec --prefix "$PWD" -- playwright install-deps chromium
"$PWD/scripts/stop-all.sh"
"$PWD/scripts/verify-all.sh"
```

After editing a service's function inventory, regenerate its Session functions block with `scripts/sync-session-functions.sh` followed by the service directory name. The suite writes fresh browser captures alongside its receipts. To refresh the gallery, set `DEMO_SCREENSHOTS` to the absolute `docs/screenshots` directory when running the suite.

[Architecture and trust boundaries](docs/architecture.md) · [RFP clause coverage](docs/rfp-scope-matrix.md) · [Browser captures](docs/screenshots)

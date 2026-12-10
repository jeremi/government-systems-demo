# How the two services fit together

The [Nairobi](../services/nairobi-ke-015/service.yaml) and [Pakistan](../services/pakistan-pk-001/service.yaml) inventories use Base Registry Engine (BReg), Registry Casework, Registry Evidence, Registry Session, and the public TypeScript SDK. Their `registry/`, `casework/`, and `evidence/project/` folders contain the native projects. Product checks consume these files directly.

```mermaid
flowchart LR
  Browser --> Session[Registry Session]
  Session --> Functions[Declared service functions]
  Session --> Casework[Registry Casework]
  Casework -->|Live source review| BReg[Base Registry Engine]
  Functions -->|Caller-scoped reads and writes| BReg
  Functions -->|Scoped assertion request| Evidence[Registry Evidence]
  Evidence -->|Fixed minimized lookup| BReg
  Functions -->|Nairobi synthetic checkout| Simulator[Payment simulator]
```

## Nairobi

- **Application and review.** The applicant's verified stand-in subject binds the Proposal to its owner. Casework gives the relevant sub-county a live review task. Approval commits the frozen permit and linked fee bill. BReg selects the tariff and allocates the public references.
- **Payment and issuance.** One declared TCP connection reaches the loopback simulator. The checkout function sends a deterministic provider request for the next attempt and binds the accepted attempt to its bill. On return, the confirmation function looks up the stored attempt over the server connection. It checks the transfer ID, request ID, bill ID, exact amount and currency, final statuses, and distinct receipt reference. The payment-recorder service role commits the bill and permit together under BReg target conditions. An observed failure releases the bill for retry. An unresolved or pending status keeps the same attempt.
- **Verification and compliance.** The QR contains the local verifier address and permit reference. Evidence's dedicated BReg lookup projects permit standing and selected public attributes. The verifier checks an ES256 signature, request nonce, audience, requirement, definition revision, assertion lifetime, and output allowlist before it reports a verdict. A separate compliance role can revoke an issued permit. A new assertion reports current standing.

The verifier reports the signed lifecycle status and validity dates. The issue action assigns the dates from the BReg clock. Calendar expiry and renewal are deployment policy seams.

The officer page requires four checked inspection items before it submits an approval. Casework enforces the assigned review authority, records the decision, and supplies the 14-day clock. Persisting structured inspection findings and enforcing their contents across clients would require a separate record or decision contract.

BReg applies the highest classification of the inputs to a scripted plan's writes. The Nairobi plan handles restricted applicant details, so its written fields use restricted storage classification. The Evidence Source uses a field-limited lookup profile and a closed output schema.

### Payment Adapter integration

The example uses the GovStack-aligned [P2G Collection Profile 0.1](../mocks/payment-simulator/P2G-SPEC.md) and its hosted checkout. For a multi-day production collection path, use the [Adapter `payments/v1` payment host and Coordinator](https://github.com/registrystack/registry-stack/tree/v0.56.1/products/adapter/examples/payment-collections). The Adapter owns durable attempts, provider bindings, reconciliation, and receipt reporting. This local bridge runs each checkout or status read in one service function call and leaves lifecycle state in BReg. The simulator requires an exact return URL. The portal remembers the permit reference for the return view. The confirmation function resolves its bill under the signed-in applicant's BReg authority.

## Pakistan

- **Catalog.** Public-facing and partner views exercise the published projection. A scoped partner can read and export the published records its jurisdiction permits. Search, instrument and sector filters, CSV, JSON, and the proof action use the same published facts.
- **Amendment.** The agency editor proposes a revision with a required Gazette citation and change reason. Technical review and BOI/AKTU validation are distinct Casework stages. The later stage excludes the earlier decider.
- **Publication.** The partner keeps reading the current edition while Casework is open. BReg applies the frozen change after final approval. Evidence signs the edition selected from the published projection.

Both synthetic staff members share the deciding profile so the rehearsal exercises Casework's identity-based separation rule. Casework answers the repeated decider with a native 403. The validation function presents a 409 workflow conflict only when the development response identifies separation of duties. Other authority refusals keep their original status. The Pakistan stage badges display the demo's review budgets.

## Local trust and deployment seams

`rstack dev` manages both product stacks and supplies its own PostgreSQL and synthetic identity and signing keys. The simulator is the extra process because the current runner has no managed payment fixture. The stand-in exercises the application flow with pairwise subjects on this host. A deployment needs the real identity provider's registered clients, scopes, and issuer trust.

The inspector and catalog use dedicated synthetic Session identities. In v0.56.1, Session supports opt-in public pages and bounded read-only BReg and Scheduling functions, while Evidence assertions in these previews still run under a signed-in synthetic inspector or partner identity. An anonymous Evidence verifier deployment needs a public relying-party route with the same narrow lookup contract and its own rate limits. In local verification, the configured run-owned Evidence connection supplies the signing key snapshot and assertion definition before the assertion request. A deployed relying party pins its verification trust independently.

The offline Session functions compiler reserves the root path against its function prefixes. The development gateway supports the root page. The scripts check the native preview and separately check the deployment projection with the explicit `/index.html` entry and the same product modules, sign-ins, and function admissions.

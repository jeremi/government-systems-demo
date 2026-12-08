import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { parse } from "yaml";

const root = new URL("../", import.meta.url);
const yaml = async (path) => parse(await readFile(new URL(path, root), "utf8"));

test("six named published records carry mandatory Gazette and edition fields", async () => {
  const journeys = await yaml("dev-journeys.yaml");
  const creates = journeys.journeys
    .flatMap((journey) => journey.steps)
    .filter(
      (step) =>
        step.path === "/v1/records/requirements" && step.method === "POST",
    );
  assert.equal(creates.length, 6);
  assert.deepEqual(
    creates.map((step) => step.body.data.reference),
    [
      "PRR-ICT-RLCO-001",
      "PRR-ICT-RLCO-002",
      "PRR-ICT-RLCO-003",
      "PRR-ICT-RLCO-004",
      "PRR-PB-RLCO-001",
      "PRR-PB-RLCO-002",
    ],
  );
  for (const step of creates) {
    assert.match(step.body.data.gazetteReference, /\S/u);
    assert.ok(Number.isSafeInteger(step.body.data.edition));
    assert.equal(step.body.data.publicationStatus, "published");
  }
});

test("published disclosure is jurisdiction-scoped and unpublished records are withheld", async () => {
  const [registry, service] = await Promise.all([
    yaml("registry/registry.yaml"),
    yaml("service.yaml"),
  ]);
  assert.deepEqual(
    registry.recordTypes.requirement.disclosureConditions.unpublished.withhold,
    "record",
  );
  assert.equal(
    registry.recordTypes.requirement.fields.find(
      (field) => field.id === "gazette-reference",
    ).required,
    true,
  );
  for (const profile of ["partner-reader", "evidence-source"]) {
    assert.deepEqual(
      registry.accessProfiles[profile].permissions.records[0].rowBoundaries,
      [{ field: "jurisdiction", claim: "jurisdictions", operator: "in" }],
    );
  }
  assert.deepEqual(service.roles.partner.accessProfiles.evidence, [
    "local-service",
  ]);
});

test("Gazette corrections are nonblank and editions advance from the guarded revision", async () => {
  const [registry, journeys, plan] = await Promise.all([
    yaml("registry/registry.yaml"),
    yaml("dev-journeys.yaml"),
    readFile(
      new URL("registry/plans/correct-published-requirement.rhai", root),
      "utf8",
    ),
  ]);
  const action = registry.actions["correct-published-requirement"];
  assert.equal(action.plan.type, "scripted");
  assert.deepEqual(action.plan.inputs, [
    "requirement",
    "summary",
    "edition",
    "current-edition",
    "effective-date",
    "legal-basis",
    "gazette-reference",
    "compliance-fee-pkr",
    "statutory-sla-days",
    "last-change-reason",
  ]);
  assert.deepEqual(action.commitGuards.targets, [
    { input: "requirement", revision: "unchanged" },
    {
      input: "requirement",
      field: "edition",
      equalsFromInput: "current-edition",
      reason: "edition-changed",
    },
  ]);
  assert.match(plan, /gazette_reference\.trim\(\)/u);
  assert.match(plan, /gazette_reference == ""/u);
  assert.match(plan, /let next_edition = current_edition \+ 1/u);
  assert.match(plan, /ctx\.inputs\.edition != next_edition/u);
  const boundarySteps = journeys.journeys
    .flatMap((journey) => journey.steps)
    .filter(
      (step) =>
        step.id.startsWith("submit-") && step.id.endsWith("-is-refused"),
    );
  assert.deepEqual(
    boundarySteps.map((step) => [
      step.id,
      step.expect.status,
      step.expect.code,
    ]),
    [
      ["submit-blank-gazette-is-refused", 422, "action.refused"],
      ["submit-skipped-edition-is-refused", 422, "action.refused"],
    ],
  );
});

test("two-stage policy enforces independent AKTU validation", async () => {
  const [registry, casework, service, session, journeys] = await Promise.all([
    yaml("registry/registry.yaml"),
    yaml("casework/casework.yaml"),
    yaml("service.yaml"),
    yaml("session.yaml"),
    yaml("dev-journeys.yaml"),
  ]);
  const stages =
    casework.reviewPolicies["requirement-correction-review"].stages;
  assert.deepEqual(
    stages.map((stage) => stage.id),
    ["technical-review", "aktu-validation"],
  );
  assert.deepEqual(stages[0].decidingProfiles, ["requirement-reviewer"]);
  assert.deepEqual(stages[1].decidingProfiles, ["requirement-reviewer"]);
  assert.equal(stages[1].excludePreviousStageReviewers, true);
  assert.deepEqual(
    casework.accessProfiles["requirement-reviewer"].requiredScopes,
    ["registry:requirements:review-source", "casework:requirements:decide"],
  );
  assert.equal(
    casework.accessProfiles["requirement-reviewer"].principalClaim,
    "sub",
  );
  assert.equal(
    casework.trustedProducers.requirements.trustedInitiatorPrincipalClaim,
    "sub",
  );
  assert.equal(
    registry.accessProfiles["requirement-review-source"].principalClaim,
    "sub",
  );
  assert.deepEqual(
    registry.accessProfiles["requirement-review-source"].requesterClients,
    ["requirement-reviewer", "requirement-validator"],
  );
  assert.deepEqual(service.roles.validator.accessProfiles.breg, [
    "requirement-review-source",
  ]);
  assert.deepEqual(service.roles.validator.accessProfiles.casework, [
    "requirement-reviewer",
  ]);
  assert.equal(
    session.modules.find((module) => module.id === "casework").sourceReads
      .sourceProfiles.validator,
    "requirement-review-source",
  );
  const bootstrap = journeys.journeys.find(
    (journey) => journey.id === "staff-requirement-review",
  ).steps[0];
  assert.deepEqual(
    bootstrap.body.staff.map((member) => member.subject),
    [
      "{{run.signInSubject.reviewer.reviewer}}",
      "{{run.signInSubject.validator.validator}}",
    ],
  );
  const displayRequired = (
    await yaml("casework/schemas/requirement-correction.schema.json")
  ).required;
  const readableContext =
    registry.accessProfiles["requirement-review-source"].permissions
      .proposals[0].readableContextFields;
  for (const field of displayRequired)
    assert.ok(readableContext.includes(field), `${field} must be readable`);
});

test("browser pages use only same-origin routes and expose no UUIDs", async () => {
  const files = await Promise.all(
    ["index.html", "editor.html", "review.html", "validate.html"].map((name) =>
      readFile(new URL(`web/public/${name}`, root), "utf8"),
    ),
  );
  const page = await readFile(new URL("web/src/page.ts", root), "utf8");
  for (const html of files) {
    assert.match(html, /Synthetic Registry Stack demonstration/u);
    assert.doesNotMatch(html, /https?:\/\//u);
  }
  assert.doesNotMatch(
    page,
    /randomUUID|record\.id.*textContent|proposal\.id.*textContent/u,
  );
  assert.match(page, /verify-requirement-edition/u);
});

test("Evidence uses a caller-bound human audience and a generated BReg source pack", async () => {
  const [target, authority, definition, service, dev] = await Promise.all([
    yaml("evidence/project/local-target.yaml"),
    yaml("evidence/project/dev-authority.yaml"),
    yaml("evidence/project/evidence.yaml"),
    yaml("service.yaml"),
    yaml("dev.yaml"),
  ]);
  assert.equal(
    target.authentication.oidc.evidenceAudienceClaim,
    "evidence_audience",
  );
  assert.equal(authority.accessProfiles["local-service"].actorKind, "human");
  assert.deepEqual(
    definition.assertionDefinitions["current-record"].grantCeiling.actorKinds,
    ["human"],
  );
  assert.deepEqual(service.functions["verify-requirement-edition"].asCaller, [
    "requirements",
    "evidence",
  ]);
  assert.equal(
    dev.people.partner.claims.evidence.evidence_audience,
    "urn:demo:resource:pakistan-requirement:evidence",
  );
});

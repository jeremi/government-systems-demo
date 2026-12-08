import assert from "node:assert/strict";
import test from "node:test";

import {
  expectRetrySafe,
  fakeContext,
} from "@registrystack/client/functions/testing";

import { handleExportRequirements } from "../functions/export-requirements/handler.ts";
import { handleListPublishedRequirements } from "../functions/list-published-requirements/handler.ts";
import { makeVerifyRequirementEditionHandler } from "../functions/verify-requirement-edition/handler.ts";

const sixRequirements = [
  {
    reference: "PRR-ICT-RLCO-001",
    jurisdiction: "PK-ICT",
    instrumentType: "licence",
    sector: "food-safety",
    issuingAgency: "Islamabad Capital Territory Administration",
    title: "Commercial Food Premises Operating Licence",
    summary:
      "Authorises commercial food premises to operate in Islamabad Capital Territory.",
    legalBasis: "Pure Food Ordinance 1960",
    gazetteReference: "SRO-114(I)/2024",
    complianceFeePkr: 25000,
    statutorySlaDays: 15,
    edition: 1,
    effectiveDate: "2024-03-01",
    publicationStatus: "published",
    lastChangeReason: "Initial publication",
  },
  {
    reference: "PRR-ICT-RLCO-002",
    jurisdiction: "PK-ICT",
    instrumentType: "registration",
    sector: "digital-economy",
    issuingAgency: "Pakistan Software Export Board",
    title: "IT & Software Export Services Registration",
    summary: "Registers eligible exporters for PSEB facilitation services.",
    legalBasis: "PSEB Facilitation Rules 2025",
    gazetteReference: "SRO-298(I)/2025",
    complianceFeePkr: 5000,
    statutorySlaDays: 7,
    edition: 2,
    effectiveDate: "2025-04-15",
    publicationStatus: "published",
    lastChangeReason: "Updated digital filing process",
  },
];

function listContext(rows = sixRequirements) {
  return fakeContext("list-published-requirements", {
    asCaller: {
      requirements: {
        list: async () => ({
          items: rows.map((domainData, index) => ({
            data: domainData,
            id: `internal-record-${index}`,
            revision: `internal-revision-${index}`,
          })),
          nextCursor: null,
        }),
      },
      evidence: { request: async () => ({}) },
    },
  });
}

test("catalog results are caller-scoped, filtered, and contain no storage identifiers", async () => {
  const request = new Request(
    "http://service.test/api/functions/list-published-requirements?instrument=registration&query=software",
  );
  const response = await handleListPublishedRequirements(
    request,
    listContext(),
  );

  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.count, 1);
  assert.equal(body.items[0].reference, "PRR-ICT-RLCO-002");
  assert.equal(JSON.stringify(body).includes("internal-record"), false);
  assert.equal(JSON.stringify(body).includes("recordId"), false);
});

test("catalog handler is retry-safe", async () => {
  await expectRetrySafe(
    handleListPublishedRequirements,
    new Request(
      "http://service.test/api/functions/list-published-requirements",
    ),
    listContext(),
  );
});

test("CSV export escapes quotes, line breaks, and spreadsheet formulas", async () => {
  const risky = {
    ...sixRequirements[0],
    title: '=HYPERLINK("https://example.invalid","click")',
    summary: 'First line\nSecond "quoted" line',
  };
  const response = await handleExportRequirements(
    new Request(
      "http://service.test/api/functions/export-requirements?format=csv",
    ),
    listContext([risky]),
  );

  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/csv/);
  assert.match(
    response.headers.get("content-disposition") ?? "",
    /pakistan-regulatory-requirements\.csv/,
  );
  const csv = await response.text();
  assert.match(
    csv,
    /"'=HYPERLINK\(""https:\/\/example\.invalid"",""click""\)"/,
  );
  assert.match(csv, /"First line\nSecond ""quoted"" line"/);
  assert.equal(csv.includes("internal-record"), false);
});

test("JSON export is caller-scoped and retry-safe", async () => {
  const request = new Request(
    "http://service.test/api/functions/export-requirements?format=json",
  );
  const context = listContext();
  const response = await handleExportRequirements(request.clone(), context);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).items.length, 2);
  await expectRetrySafe(handleExportRequirements, request, context);
});

test("signed edition verification checks both the selected reference and committed edition", async () => {
  const handler = makeVerifyRequirementEditionHandler(async () => ({
    values: {
      "urn:demo:evidence:pakistan-requirement:reference": "PRR-ICT-RLCO-001",
      "urn:demo:evidence:pakistan-requirement:edition": 1,
    },
    proof: {
      verified: true,
      alg: "ES256",
      kid: "pakistan-demo-key",
      issuedAt: "2026-12-08T00:00:00Z",
      validUntil: "2026-12-08T00:05:00Z",
      digest: "sha256:verified-edition-digest",
      compact: "header.payload.signature",
    },
  }));
  const context = fakeContext("verify-requirement-edition", {
    asCaller: {
      requirements: {
        call: async () => ({
          data: { data: { domainData: sixRequirements[0] } },
        }),
      },
      evidence: { request: async () => ({}) },
    },
  });
  const request = new Request(
    "http://service.test/api/functions/verify-requirement-edition",
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ reference: "PRR-ICT-RLCO-001" }),
    },
  );

  const response = await handler(request.clone(), context);
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.reference, "PRR-ICT-RLCO-001");
  assert.equal(result.edition, 1);
  assert.equal(result.proof.verified, true);
  await expectRetrySafe(handler, request, context);
});

test("mismatched signed reference or edition fails closed", async () => {
  const handler = makeVerifyRequirementEditionHandler(async () => ({
    values: {
      "urn:demo:evidence:pakistan-requirement:reference": "PRR-ICT-RLCO-999",
      "urn:demo:evidence:pakistan-requirement:edition": 2,
    },
    proof: {
      verified: true,
      alg: "ES256",
      kid: "pakistan-demo-key",
      issuedAt: "2026-12-08T00:00:00Z",
      validUntil: "2026-12-08T00:05:00Z",
      digest: "sha256:mismatch",
      compact: "header.payload.signature",
    },
  }));
  const context = fakeContext("verify-requirement-edition", {
    asCaller: {
      requirements: {
        call: async () => ({
          data: { data: { domainData: sixRequirements[0] } },
        }),
      },
      evidence: { request: async () => ({}) },
    },
  });
  const response = await handler(
    new Request(
      "http://service.test/api/functions/verify-requirement-edition",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ reference: "PRR-ICT-RLCO-001" }),
      },
    ),
    context,
  );

  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), {
    message: "The signed edition did not match the published requirement.",
  });
});

test("caller-scoped lookup refusal is normalized to not found without requesting Evidence", async () => {
  let evidenceRequests = 0;
  const handler = makeVerifyRequirementEditionHandler(async () => {
    evidenceRequests += 1;
    throw new Error("Evidence must not be requested for a concealed record.");
  });
  const context = fakeContext("verify-requirement-edition", {
    asCaller: {
      requirements: {
        call: async () => {
          throw { status: 403, problem: { code: "profile.not-authorized" } };
        },
      },
      evidence: { request: async () => ({}) },
    },
  });
  const response = await handler(
    new Request(
      "http://service.test/api/functions/verify-requirement-edition",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ reference: "PRR-ICT-RLCO-001" }),
      },
    ),
    context,
  );
  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), {
    message: "No published requirement was found.",
  });
  assert.equal(evidenceRequests, 0);
});

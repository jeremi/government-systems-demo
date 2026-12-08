import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { parse } from "yaml";

import {
  expectRetrySafe,
  fakeContext,
} from "@registrystack/client/functions/testing";

import { handlePermitDashboard } from "../functions/permit-dashboard/handler.ts";
import { makeConfirmFeePaymentHandler } from "../functions/confirm-fee-payment/handler.ts";
import { makeStartFeePaymentHandler } from "../functions/start-fee-payment/handler.ts";
import { handleSubmitPermitApplication } from "../functions/submit-permit-application/handler.ts";
import { makeVerifyPermitHandler } from "../functions/verify-permit-qr/handler.ts";

test("the permit assessment plan receives every value it writes from the application", async () => {
  const contract = await readFile(
    new URL("../registry/registry.yaml", import.meta.url),
    "utf8",
  );
  const project = parse(contract) as {
    actions: Record<string, { plan: { inputs: string[] } }>;
  };
  assert.deepEqual(project.actions["apply-for-permit"].plan.inputs, [
    "applicant-id",
    "kra-pin",
    "contact-phone",
    "business-name",
    "ubp-reference",
    "premise-address",
    "office",
    "category",
    "operating-hours",
    "fire-clearance-ref",
    "health-clearance-ref",
  ]);
});

test("scripted plans return typed inputs instead of fixed-plan placeholders", async () => {
  const contract = await readFile(
    new URL("../registry/registry.yaml", import.meta.url),
    "utf8",
  );
  const assessment = await readFile(
    new URL(
      "../registry/plans/assess-authoritative-tariff.rhai",
      import.meta.url,
    ),
    "utf8",
  );
  const issuance = await readFile(
    new URL("../registry/plans/issue-paid-permit.rhai", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(assessment, /fromInput/);
  assert.doesNotMatch(issuance, /fromInput/);
  const project = parse(contract) as {
    actions: Record<string, { plan: { inputs: string[] } }>;
  };
  assert.deepEqual(
    project.actions["record-fee-receipt-and-issue"].plan.inputs,
    ["permit", "bill", "payment-receipt-ref", "paid-at"],
  );
});

test("preview seeds bind records to the applicant pairwise subject", async () => {
  const contract = await readFile(
    new URL("../registry/registry.yaml", import.meta.url),
    "utf8",
  );
  const seedPlan = await readFile(
    new URL("../registry/plans/seed-demo-permit.rhai", import.meta.url),
    "utf8",
  );
  const journeys = await readFile(
    new URL("../dev-journeys.yaml", import.meta.url),
    "utf8",
  );
  assert.match(contract, /seed-permit:/);
  assert.doesNotMatch(contract, /seed-demo-permit:/);
  assert.match(seedPlan, /ctx\.inputs\["applicant-id"\]/);
  assert.doesNotMatch(seedPlan, /"applicant-one"/);
  assert.equal(
    journeys.match(
      /\{\{run\.signInSubject\.esignet-applicant\.applicant-one\}\}/g,
    )?.length,
    3,
  );
});

const permit = {
  id: "permit-internal-1",
  revision: "1",
  data: {
    permitReference: "NCC-LP-2026-000001",
    businessName: "Acacia Garden Restaurant",
    ubpReference: "UBP-2026-0012",
    office: "westlands",
    category: "restaurant-hotel",
    status: "approved-awaiting-payment",
    feeAmountMinor: 3_000_000,
    currency: "KES",
    currencyScale: 2,
  },
};

const bill = {
  id: "bill-internal-1",
  revision: "1",
  data: {
    permitId: permit.id,
    billReference: "NCC-BILL-2026-000001",
    amountMinor: 3_000_000,
    currency: "KES",
    currencyScale: 2,
    billStatus: "due",
    attemptCount: 0,
  },
};

function applicantContext(
  name: string,
  overrides: Record<string, unknown> = {},
) {
  return fakeContext(
    name as never,
    {
      caller: {
        kind: "person",
        via: "page",
        person: {
          issuer: "https://issuer.example",
          subject: "applicant-one",
          signInKind: "esignet-applicant",
          claims: {},
        },
      },
      ...overrides,
    } as never,
  );
}

test("application submission injects the signed-in applicant and is retry-safe", async () => {
  let input: Record<string, unknown> | undefined;
  const context = applicantContext("submit-permit-application", {
    asCaller: {
      permits: {
        proposals: {
          start: async (_action: string, value: Record<string, unknown>) => (
            (input = value),
            { id: "proposal-1" }
          ),
          submit: async () => ({
            id: "proposal-1",
            state: "submitted",
            status: "in-review",
          }),
        },
      },
    },
  });
  const request = new Request(
    "http://service.test/api/functions/submit-permit-application",
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        businessName: "Acacia Garden Restaurant",
        kraPin: "A000000001B",
        contactPhone: "+254700000001",
        ubpReference: "UBP-2026-0012",
        premiseAddress: "Westlands Road",
        office: "westlands",
        category: "restaurant-hotel",
        operatingHours: "10:00-22:00",
        fireClearanceRef: "FIRE-001",
        healthClearanceRef: "HEALTH-001",
      }),
    },
  );
  const response = await handleSubmitPermitApplication(
    request.clone(),
    context as never,
  );
  assert.equal(response.status, 201);
  assert.equal(input?.applicantId, "applicant-one");
  assert.equal("feeAmountMinor" in (input ?? {}), false);
  await expectRetrySafe(
    handleSubmitPermitApplication as never,
    request,
    context as never,
  );
});

test("dashboard exposes public references but no opaque record ids", async () => {
  const context = applicantContext("permit-dashboard", {
    asCaller: {
      permits: {
        list: async (type: string) => ({
          items: type === "permit" ? [permit] : [bill],
          nextCursor: null,
        }),
        proposals: { list: async () => ({ items: [], nextCursor: null }) },
      },
    },
  });
  const request = new Request(
    "http://service.test/api/functions/permit-dashboard",
  );
  const response = await handlePermitDashboard(
    request.clone(),
    context as never,
  );
  const body = await response.json();
  assert.equal(body.items[0].permitRef, "NCC-LP-2026-000001");
  assert.equal(JSON.stringify(body).includes("permit-internal-1"), false);
  await expectRetrySafe(
    handlePermitDashboard as never,
    request,
    context as never,
  );
});

test("payment start uses one root return URL and binds the acknowledged provider ids", async () => {
  let headers: Headers | undefined;
  let invoked: Record<string, unknown> | undefined;
  let conditionInput: Record<string, unknown> | undefined;
  let permitListOptions: Record<string, unknown> | undefined;
  const handler = makeStartFeePaymentHandler(async (_url, init) => {
    headers = new Headers(init?.headers);
    const body = JSON.parse(String(init?.body));
    return Response.json({
      responseCode: "00",
      requestID: body.requestId,
      rtpId: body.rtpId,
      transferRequestId: "transfer-verified-1",
    });
  });
  const context = applicantContext("start-fee-payment", {
    connections: { "payment-gateway": { host: "127.0.0.1", port: 8008 } },
    secrets: { "payment-gateway-token": "test-token" },
    asCaller: {
      permits: {
        list: async (type: string, options: Record<string, unknown>) => {
          if (type === "permit") permitListOptions = options;
          return { items: type === "permit" ? [permit] : [bill] };
        },
      },
    },
    asService: {
      permits: {
        targetConditions: async (
          _action: string,
          value: Record<string, unknown>,
        ) => ((conditionInput = value), { token: "conditions" }),
        invoke: async (_action: string, input: Record<string, unknown>) => (
          (invoked = input),
          {}
        ),
      },
    },
  });
  const request = new Request(
    "http://application.test/api/functions/start-fee-payment",
    {
      method: "POST",
      body: JSON.stringify({ permitRef: "NCC-LP-2026-000001" }),
    },
  );
  const response = await handler(request.clone(), context as never);
  assert.equal(response.status, 200);
  assert.deepEqual(permitListOptions?.where, {
    permitReference: "NCC-LP-2026-000001",
  });
  assert.equal(
    headers?.get("x-return-url"),
    "http://application.test/?paymentReturn=1",
  );
  assert.equal(invoked?.transferRequestId, "transfer-verified-1");
  assert.deepEqual(conditionInput, { billId: "bill-internal-1" });
  await expectRetrySafe(handler as never, request, context as never);
});

test("payment confirmation validates all six provider correlations before issue", async () => {
  const pendingBill = {
    ...bill,
    data: {
      ...bill.data,
      billStatus: "attempt-pending",
      attemptCount: 1,
      activeTransferRequestId: "transfer-verified-1",
      activeRequestId: "r123456789ab",
      activeWireBillId: "b123456789",
    },
  };
  let issued = false;
  let conditionInput: Record<string, unknown> | undefined;
  const handler = makeConfirmFeePaymentHandler(async () =>
    Response.json({
      transferRequestId: "transfer-verified-1",
      RequestId: "r123456789ab",
      rtpId: 1001,
      billId: "b123456789",
      amount: 30000,
      currency: "KES",
      requestStatus: "COM",
      paymentStatus: "PAID",
      PaymentReferenceID: "SIM-RECEIPT-1",
      lastUpdateDate: 1792134000,
    }),
  );
  const context = applicantContext("confirm-fee-payment", {
    connections: { "payment-gateway": { host: "127.0.0.1", port: 8008 } },
    secrets: { "payment-gateway-token": "test-token" },
    asCaller: {
      permits: {
        list: async (type: string) => ({
          items: type === "permit" ? [permit] : [pendingBill],
        }),
      },
    },
    asService: {
      permits: {
        targetConditions: async (
          _action: string,
          value: Record<string, unknown>,
        ) => ((conditionInput = value), { token: "conditions" }),
        invoke: async () => ((issued = true), {}),
      },
    },
  });
  const request = new Request(
    "http://application.test/api/functions/confirm-fee-payment",
    {
      method: "POST",
      body: JSON.stringify({
        permitRef: "NCC-LP-2026-000001",
        transferRequestId: "untrusted-browser-value",
      }),
    },
  );
  const response = await handler(request.clone(), context as never);
  assert.equal((await response.json()).state, "issued");
  assert.equal(issued, true);
  assert.deepEqual(conditionInput, {
    permitId: "permit-internal-1",
    billId: "bill-internal-1",
  });
  await expectRetrySafe(handler as never, request, context as never);
});

test("a mismatched payment status is held and never issues", async () => {
  const pendingBill = {
    ...bill,
    data: {
      ...bill.data,
      billStatus: "attempt-pending",
      activeTransferRequestId: "transfer-verified-1",
      activeRequestId: "r123456789ab",
      activeWireBillId: "b123456789",
    },
  };
  const handler = makeConfirmFeePaymentHandler(async () =>
    Response.json({
      transferRequestId: "wrong",
      RequestId: "r123456789ab",
      rtpId: 1001,
      billId: "b123456789",
      amount: 30000,
      currency: "KES",
      requestStatus: "COM",
      paymentStatus: "PAID",
      PaymentReferenceID: "SIM-RECEIPT-1",
      lastUpdateDate: 1792134000,
    }),
  );
  const context = applicantContext("confirm-fee-payment", {
    connections: { "payment-gateway": { host: "127.0.0.1", port: 8008 } },
    secrets: { "payment-gateway-token": "test-token" },
    asCaller: {
      permits: {
        list: async (type: string) => ({
          items: type === "permit" ? [permit] : [pendingBill],
        }),
      },
    },
    asService: {
      permits: { invoke: async () => assert.fail("must not issue") },
    },
  });
  assert.equal(
    (
      await handler(
        new Request(
          "http://application.test/api/functions/confirm-fee-payment",
          {
            method: "POST",
            body: JSON.stringify({ permitRef: "NCC-LP-2026-000001" }),
          },
        ),
        context as never,
      )
    ).status,
    502,
  );
});

test("an overprecision payment amount is held before binary float rounding", async () => {
  const pendingBill = {
    ...bill,
    data: {
      ...bill.data,
      billStatus: "attempt-pending",
      activeTransferRequestId: "transfer-verified-1",
      activeRequestId: "r123456789ab",
      activeWireBillId: "b123456789",
    },
  };
  const handler = makeConfirmFeePaymentHandler(
    async () =>
      new Response(
        '{"transferRequestId":"transfer-verified-1","RequestId":"r123456789ab","rtpId":1001,"billId":"b123456789","amount":30000.000000000000000001,"currency":"KES","requestStatus":"COM","paymentStatus":"PAID","PaymentReferenceID":"SIM-RECEIPT-1","lastUpdateDate":1792134000}',
        { headers: { "content-type": "application/json" } },
      ),
  );
  const context = applicantContext("confirm-fee-payment", {
    connections: { "payment-gateway": { host: "127.0.0.1", port: 8008 } },
    secrets: { "payment-gateway-token": "test-token" },
    asCaller: {
      permits: {
        list: async (type: string) => ({
          items: type === "permit" ? [permit] : [pendingBill],
        }),
      },
    },
    asService: {
      permits: { invoke: async () => assert.fail("must not issue") },
    },
  });
  const response = await handler(
    new Request("http://application.test/api/functions/confirm-fee-payment", {
      method: "POST",
      body: JSON.stringify({ permitRef: "NCC-LP-2026-000001" }),
    }),
    context as never,
  );
  assert.equal(response.status, 502);
});

test("a nested amount cannot replace the top-level payment lexeme", async () => {
  let issued = false;
  const pendingBill = {
    ...bill,
    data: {
      ...bill.data,
      billStatus: "attempt-pending",
      activeTransferRequestId: "transfer-verified-1",
      activeRequestId: "r123456789ab",
      activeWireBillId: "b123456789",
    },
  };
  const handler = makeConfirmFeePaymentHandler(
    async () =>
      new Response(
        '{"transferRequestId":"transfer-verified-1","RequestId":"r123456789ab","rtpId":1001,"billId":"b123456789","amount":1,"currency":"KES","requestStatus":"COM","paymentStatus":"PAID","PaymentReferenceID":"SIM-RECEIPT-1","lastUpdateDate":1792134000,"metadata":{"amount":30000}}',
        { headers: { "content-type": "application/json" } },
      ),
  );
  const context = applicantContext("confirm-fee-payment", {
    connections: { "payment-gateway": { host: "127.0.0.1", port: 8008 } },
    secrets: { "payment-gateway-token": "test-token" },
    asCaller: {
      permits: {
        list: async (type: string) => ({
          items: type === "permit" ? [permit] : [pendingBill],
        }),
      },
    },
    asService: {
      permits: {
        targetConditions: async () => ({}),
        invoke: async () => {
          issued = true;
        },
      },
    },
  });
  const response = await handler(
    new Request("http://application.test/api/functions/confirm-fee-payment", {
      method: "POST",
      body: JSON.stringify({ permitRef: "NCC-LP-2026-000001" }),
    }),
    context as never,
  );
  assert.equal(response.status, 502);
  assert.equal(issued, false);
});

test("verified permit binds the requested reference to the signed structured value", async () => {
  const handler = makeVerifyPermitHandler(async () => ({
    values: {
      "urn:demo:evidence:nairobi-permit:public-fields": {
        form: "reviewed-structured-value",
        schema: "urn:demo:schema:nairobi-permit:public-fields:v1",
        fields: {
          permitReference: "NCC-LP-2026-000001",
          businessName: "Acacia Garden Restaurant",
          ubpReference: "UBP-2026-0012",
          category: "restaurant-hotel",
          office: "westlands",
          status: "issued",
          validFrom: "2026-12-08",
          validUntil: "2027-12-08",
          revocationReason: "",
        },
      },
    },
    proof: {
      verified: true,
      alg: "ES256",
      kid: "key-1",
      issuedAt: "2026-12-08T00:00:00Z",
      validUntil: "2026-12-08T00:05:00Z",
      digest: "sha256:proof",
      compact: "header.payload.signature",
    },
  }));
  const context = applicantContext("verify-permit-qr", {
    asCaller: { evidence: { call: async () => ({}) } },
  });
  const request = new Request(
    "http://application.test/api/functions/verify-permit-qr?ref=NCC-LP-2026-000001",
  );
  const response = await handler(request.clone(), context as never);
  assert.equal((await response.json()).verdict, "VALID_ISSUED");
  await expectRetrySafe(handler as never, request, context as never);
});

import { expect, test, type Browser, type Page } from "@playwright/test";

import {
  assertNoUuids,
  captureScreenshot,
  guardBrowser,
  readRunReport,
  signIn,
} from "./preview.js";

const report = readRunReport("NAIROBI_RUN_REPORT");
const application = new URL(report.application);

async function applicantContext(browser: Browser, actor = "applicant-one") {
  const context = await browser.newContext({
    deviceScaleFactor: 2,
    viewport: { width: 1440, height: 1050 },
    serviceWorkers: "block",
  });
  await guardBrowser(context, [application.origin, "http://127.0.0.1:8008"]);
  const page = await signIn(context, report, "esignet-applicant", actor, "/");
  return { context, page };
}

async function staffContext(
  browser: Browser,
  kind: "reviewer" | "revoker" | "inspector",
  actor: string,
  path: "/review.html" | "/revoke.html" | "/verify.html",
) {
  const context = await browser.newContext({
    deviceScaleFactor: 2,
    viewport: { width: 1440, height: 1050 },
    serviceWorkers: "block",
  });
  await guardBrowser(context, [application.origin, "http://127.0.0.1:8008"]);
  const page = await signIn(context, report, kind, actor, path);
  return { context, page };
}

interface EstablishmentDetails {
  businessName: string;
  ubpReference: string;
  kraPin: string;
  fireClearanceRef: string;
  healthClearanceRef: string;
}

const gate6Establishment: EstablishmentDetails = {
  businessName: "Parklands Heritage Grill",
  ubpReference: "UBP-NBO-51820",
  kraPin: "P051820914K",
  fireClearanceRef: "FIRE-2026-5182",
  healthClearanceRef: "HEALTH-2026-5182",
};

const gate7Establishment: EstablishmentDetails = {
  businessName: "Riverside Jazz Bistro",
  ubpReference: "UBP-NBO-62410",
  kraPin: "P062410832K",
  fireClearanceRef: "FIRE-2026-6241",
  healthClearanceRef: "HEALTH-2026-6241",
};

async function submitApplication(
  page: Page,
  establishment: EstablishmentDetails,
) {
  const { businessName } = establishment;
  await page.getByRole("button", { name: "New permit application" }).click();
  await page.getByLabel("Business name").fill(businessName);
  await page.getByLabel("KRA PIN").fill(establishment.kraPin);
  await page.getByLabel("Contact phone").fill("+254700000111");
  await page
    .getByLabel("Unified business permit reference")
    .fill(establishment.ubpReference);
  await page.getByLabel("Premises address").fill("Kilimani Road, Westlands");
  await page.getByLabel("Sub-county").selectOption("westlands");
  await page.getByLabel("Licence category").selectOption("restaurant-hotel");
  await page.getByLabel("Operating hours").fill("10:00 to 22:00");
  await page
    .getByLabel("Fire clearance reference")
    .fill(establishment.fireClearanceRef);
  await page
    .getByLabel("Public health clearance reference")
    .fill(establishment.healthClearanceRef);
  let captured: { status: number; body: { proposalId?: string } } | undefined;
  const endpoint = "**/api/functions/submit-permit-application";
  await page.route(endpoint, async (route) => {
    if (route.request().method() !== "POST") {
      await route.continue();
      return;
    }
    const response = await route.fetch();
    const text = await response.text();
    captured = {
      status: response.status(),
      body: JSON.parse(text) as { proposalId?: string },
    };
    await route.fulfill({ response, body: text });
  });
  try {
    await page
      .getByRole("button", { name: "Submit for premises review" })
      .click();
    await expect(page.getByRole("status")).toContainText(
      "Application submitted",
    );
  } finally {
    await page.unroute(endpoint);
  }
  expect(captured?.status, JSON.stringify(captured?.body)).toBe(201);
  expect(captured?.body.proposalId).toMatch(
    /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/,
  );
  await expect(page.getByText(businessName, { exact: true })).toBeVisible();
  return { businessName, proposalId: captured!.body.proposalId! };
}

async function assertSeedDashboard(page: Page) {
  const dashboard = await page.evaluate(async () => {
    const response = await fetch("/api/functions/permit-dashboard", {
      headers: { Accept: "application/json", "Registry-Client": "page" },
    });
    return { status: response.status, body: await response.json() };
  });
  expect(dashboard.status, JSON.stringify(dashboard.body)).toBe(200);
  for (const businessName of [
    "Kilimani Craft Lounge",
    "Waiyaki Wines & Mart",
    "Westlands Terrace",
  ]) {
    await expect(page.getByText(businessName, { exact: true })).toBeVisible();
  }
}

async function approveApplication(page: Page, businessName: string) {
  const deadline = Date.now() + 30_000;
  let application = page
    .locator("[data-application]")
    .filter({ hasText: businessName });
  while ((await application.count()) === 0 && Date.now() < deadline) {
    await page.getByRole("button", { name: "Refresh applications" }).click();
    await page.waitForTimeout(400);
    application = page
      .locator("[data-application]")
      .filter({ hasText: businessName });
  }
  await expect(application).toHaveCount(1);
  await application.getByRole("button", { name: "Open inspection" }).click();
  for (const label of [
    "Zoning verified",
    "At least 300 metres from schools",
    "Fire safety reference checked",
    "Public health reference checked",
  ]) {
    await page.getByLabel(label).check();
  }
  await page
    .getByLabel("Inspection remarks")
    .fill("Premises inspection completed and references checked.");
  await page.getByRole("button", { name: "Claim application" }).click();
  await page
    .getByRole("button", { name: "Approve and generate fee bill" })
    .click();
  await expect(page.getByRole("status")).toContainText("Fee bill generated");
}

async function findTaskRef(page: Page, businessName: string) {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    const found = await page.evaluate(async (name) => {
      const query = new URLSearchParams({ queue: "permit-applications" });
      const listed = await fetch(
        `/registry/casework/v1/review-tasks?${query}`,
        {
          headers: { Accept: "application/json", "Registry-Client": "page" },
        },
      );
      if (!listed.ok) throw new Error("review-list");
      const body = (await listed.json()) as {
        items: { taskId: string; revision: number }[];
      };
      for (const task of body.items) {
        const response = await fetch(
          `/registry/casework/v1/review-tasks/${encodeURIComponent(task.taskId)}/context`,
          {
            headers: { Accept: "application/json", "Registry-Client": "page" },
          },
        );
        if (
          response.ok &&
          JSON.stringify(await response.json()).includes(name)
        ) {
          return task;
        }
      }
      return null;
    }, businessName);
    if (found) return found;
    await page.waitForTimeout(250);
  }
  throw new Error("review-task-not-found");
}

async function refreshUntilFeeDue(page: Page, businessName: string) {
  const row = page.locator("[data-permit]").filter({ hasText: businessName });
  const deadline = Date.now() + 30_000;
  while (
    ((await row.count()) === 0 ||
      !(await row
        .locator(".status-badge")
        .isVisible()
        .catch(() => false))) &&
    Date.now() < deadline
  ) {
    await page.getByRole("button", { name: "Refresh dashboard" }).click();
    await page.waitForTimeout(400);
  }
  await expect(row).toContainText("Fee due");
  return row;
}

async function inspectorVerifier(browser: Browser, target: string) {
  const verifier = await staffContext(
    browser,
    "inspector",
    "inspector",
    "/verify.html",
  );
  await verifier.page.goto(new URL(target, application).href);
  return verifier;
}

async function completeHostedDecision(page: Page, decision: "Pay" | "Decline") {
  await expect(page).toHaveURL(/^http:\/\/127\.0\.0\.1:8008\/pay\//);
  const returnNavigation = page.waitForRequest((request) => {
    if (!request.isNavigationRequest()) return false;
    const url = new URL(request.url());
    return (
      url.origin === application.origin &&
      url.searchParams.get("paymentReturn") === "1"
    );
  });
  let confirmed: { status: number; text: string } | undefined;
  const confirmEndpoint = "**/api/functions/confirm-fee-payment";
  await page.route(confirmEndpoint, async (route) => {
    if (route.request().method() !== "POST") {
      await route.continue();
      return;
    }
    const response = await route.fetch();
    const text = await response.text();
    confirmed = { status: response.status(), text };
    await route.fulfill({ response, body: text });
  });
  let navigation;
  try {
    const confirmation = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/functions/confirm-fee-payment") &&
        response.request().method() === "POST",
    );
    await page.getByRole("button", { name: decision, exact: true }).click();
    [navigation] = await Promise.all([returnNavigation, confirmation]);
  } finally {
    await page.unroute(confirmEndpoint);
  }
  expect(navigation.redirectedFrom()?.url()).toMatch(
    /^http:\/\/127\.0\.0\.1:8008\/pay\//,
  );
  expect(confirmed?.status, confirmed?.text).toBe(200);
  await expect(page).toHaveURL(new URL("/", application).href);
}

async function verifyIssued(
  page: Page,
  browser: Browser,
  establishment: EstablishmentDetails,
) {
  const { businessName } = establishment;
  const permit = page
    .locator("[data-permit]")
    .filter({ hasText: businessName });
  await expect(permit).toHaveCount(1);
  await expect(
    permit.getByText("Permit issued", { exact: true }),
  ).toBeVisible();
  await expect(permit.getByText(/^SIM-/)).toBeVisible();
  await expect(permit.locator(".permit-qr svg")).toBeVisible();
  const target = await permit
    .getByRole("link", { name: "Open public permit verifier" })
    .getAttribute("href");
  expect(target).toMatch(/^\/verify\.html\?ref=NCC-LP-2026-[0-9]{6}$/);
  const verifier = await inspectorVerifier(browser, target!);
  await expect(
    verifier.page.getByText("VALID ISSUED", { exact: true }),
  ).toBeVisible();
  await expect(verifier.page.getByText("Verified JWS signature")).toBeVisible();
  for (const label of ["Applicant identity", "KRA PIN", "Phone number"]) {
    await expect(verifier.page.getByText(label, { exact: true })).toBeVisible();
  }
  for (const restrictedValue of [
    establishment.kraPin,
    "+254700000111",
    establishment.fireClearanceRef,
    establishment.healthClearanceRef,
  ]) {
    await expect(verifier.page.locator("body")).not.toContainText(
      restrictedValue,
    );
  }
  await assertNoUuids(verifier.page);
  await captureScreenshot(verifier.page, "nairobi-valid-issued");
  return verifier;
}

test("@gate6 applicant, officer, hosted payment, permit and signed verifier happy path", async ({
  browser,
}) => {
  const applicant = await applicantContext(browser);
  await assertSeedDashboard(applicant.page);
  const { businessName } = await submitApplication(
    applicant.page,
    gate6Establishment,
  );

  const reviewer = await staffContext(
    browser,
    "reviewer",
    "westlands-reviewer",
    "/review.html",
  );
  await approveApplication(reviewer.page, businessName);
  await assertNoUuids(reviewer.page);
  await captureScreenshot(reviewer.page, "nairobi-officer-checklist");

  const permit = await refreshUntilFeeDue(applicant.page, businessName);
  await permit.getByRole("button", { name: /^Pay KES/ }).click();
  await expect(applicant.page).toHaveURL(/^http:\/\/127\.0\.0\.1:8008\/pay\//);
  await expect(
    applicant.page.getByText("Synthetic payment simulator, no real money"),
  ).toBeVisible();
  await captureScreenshot(applicant.page, "nairobi-hosted-checkout");
  await completeHostedDecision(applicant.page, "Pay");
  await expect(applicant.page.getByRole("status")).toContainText(
    "Payment confirmed",
  );
  const verifier = await verifyIssued(
    applicant.page,
    browser,
    gate6Establishment,
  );
  await assertNoUuids(applicant.page);
  await captureScreenshot(applicant.page, "nairobi-issued-permit");

  await Promise.all([
    verifier.context.close(),
    reviewer.context.close(),
    applicant.context.close(),
  ]);
});

test("@gate7 ownership, payment refusal and signed revocation paths", async ({
  browser,
}) => {
  const owner = await applicantContext(browser);
  const { businessName, proposalId } = await submitApplication(
    owner.page,
    gate7Establishment,
  );
  const reviewer = await staffContext(
    browser,
    "reviewer",
    "westlands-reviewer",
    "/review.html",
  );
  const westlandsTask = await findTaskRef(reviewer.page, businessName);
  const starehe = await staffContext(
    browser,
    "reviewer",
    "starehe-reviewer",
    "/review.html",
  );
  await starehe.page
    .getByRole("button", { name: "Refresh applications" })
    .click();
  await expect(starehe.page.getByText(businessName)).toHaveCount(0);
  await expect(starehe.page.getByText("Staff restricted")).toHaveCount(0);
  const exactTaskRefusals = await starehe.page.evaluate(async (task) => {
    const path = `/registry/casework/v1/review-tasks/${encodeURIComponent(task.taskId)}`;
    const context = await fetch(`${path}/context`, {
      headers: { Accept: "application/json", "Registry-Client": "page" },
    });
    const claim = await fetch(`${path}/claim`, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Idempotency-Key": crypto.randomUUID(),
        "If-Match": `"${task.revision}"`,
        "Registry-Client": "page",
      },
    });
    return [context.status, claim.status];
  }, westlandsTask);
  expect(
    exactTaskRefusals.every((status) => status === 403 || status === 404),
  ).toBe(true);

  await approveApplication(reviewer.page, businessName);
  const permit = await refreshUntilFeeDue(owner.page, businessName);
  const permitRef = (
    await permit.locator("[data-permit-reference]").textContent()
  )?.trim();
  expect(permitRef).toMatch(/^NCC-LP-2026-[0-9]{6}$/);
  const billRef = (await permit.locator("[data-bill-reference]").textContent())
    ?.replace(/^Invoice\s+/u, "")
    .trim();
  expect(billRef).toMatch(/^NCC-BILL-2026-[0-9]{6}$/);

  const other = await applicantContext(browser, "applicant-two");
  const crossOwnerPay = await other.page.evaluate(async (ref) => {
    const response = await fetch("/api/functions/start-fee-payment", {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        "Idempotency-Key": crypto.randomUUID(),
        "Registry-Client": "page",
      },
      body: JSON.stringify({ permitRef: ref }),
    });
    return response.status;
  }, permitRef);
  expect([403, 404]).toContain(crossOwnerPay);
  const crossOwnerProposal = await other.page.evaluate(async (id) => {
    const query = new URLSearchParams({ accessProfile: "permit-applicant" });
    const response = await fetch(
      `/registry/permits/v1/proposals/${id}?${query}`,
      {
        headers: { Accept: "application/json", "Registry-Client": "page" },
      },
    );
    return response.status;
  }, proposalId);
  expect(crossOwnerProposal).toBe(404);
  const ownedRecordIds = await owner.page.evaluate(
    async ({ permitReference, billReference }) => {
      async function recordId(
        route: "permits" | "fee-bills",
        field: "permitReference" | "billReference",
        value: string,
      ) {
        const query = new URLSearchParams({
          accessProfile: "permit-applicant",
          $filter: `${field} eq '${value}'`,
          $select: field,
        });
        const response = await fetch(
          `/registry/permits/v1/records/${route}?${query}`,
          {
            headers: { Accept: "application/json", "Registry-Client": "page" },
          },
        );
        if (!response.ok) throw new Error(`record-list-${route}`);
        const data = (await response.json()) as {
          items: { recordId: string }[];
        };
        if (data.items.length !== 1) throw new Error(`record-count-${route}`);
        return data.items[0].recordId;
      }
      return {
        permitId: await recordId("permits", "permitReference", permitReference),
        billId: await recordId("fee-bills", "billReference", billReference),
      };
    },
    { permitReference: permitRef!, billReference: billRef! },
  );
  const exactRecordRefusals = await other.page.evaluate(async (ids) => {
    return Promise.all(
      [
        ["permits", ids.permitId],
        ["fee-bills", ids.billId],
      ].map(async ([route, id]) => {
        const query = new URLSearchParams({
          accessProfile: "permit-applicant",
        });
        const response = await fetch(
          `/registry/permits/v1/records/${route}/${encodeURIComponent(id)}?${query}`,
          {
            headers: { Accept: "application/json", "Registry-Client": "page" },
          },
        );
        return response.status;
      }),
    );
  }, ownedRecordIds);
  expect(exactRecordRefusals).toEqual([404, 404]);
  await expect(other.page.getByText(businessName)).toHaveCount(0);

  const directPaymentActions = await owner.page.evaluate(async () => {
    return Promise.all(
      ["bind-payment-attempt", "record-fee-receipt-and-issue"].flatMap(
        (action) =>
          ["target-conditions", "invoke"].map(async (operation) => {
            const suffix = operation === "invoke" ? "" : `/${operation}`;
            const response = await fetch(
              `/registry/permits/v1/actions/${action}${suffix}`,
              {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  "Registry-Client": "page",
                },
                body: JSON.stringify({
                  input: { permitId: crypto.randomUUID() },
                  ...(operation === "invoke" ? { preconditions: {} } : {}),
                }),
              },
            );
            return response.status;
          }),
      ),
    );
  });
  expect(directPaymentActions).toEqual([404, 404, 404, 404]);

  await permit.getByRole("button", { name: /^Pay KES/ }).click();
  await completeHostedDecision(owner.page, "Decline");
  await expect(owner.page.getByRole("status")).toContainText(
    "Payment was not completed",
  );
  await expect(
    owner.page.getByRole("button", { name: "Retry payment" }),
  ).toBeVisible();

  const unpaidVerifier = await inspectorVerifier(
    browser,
    "/verify.html?ref=NCC-LP-2026-999999",
  );
  await expect(
    unpaidVerifier.page.getByText("NOT FOUND", { exact: true }),
  ).toBeVisible();
  await expect(
    unpaidVerifier.page.getByText("Verified JWS signature"),
  ).toHaveCount(0);
  await unpaidVerifier.page.goto(
    new URL(`/verify.html?ref=${encodeURIComponent(permitRef!)}`, application)
      .href,
  );
  await expect(
    unpaidVerifier.page.getByText("UNPAID NOT ISSUED", { exact: true }),
  ).toBeVisible();
  await unpaidVerifier.context.close();

  await owner.page.getByRole("button", { name: "Retry payment" }).click();
  await completeHostedDecision(owner.page, "Pay");
  await expect(owner.page.getByRole("status")).toContainText(
    "Payment confirmed",
  );
  const issuedVerifier = await verifyIssued(
    owner.page,
    browser,
    gate7Establishment,
  );
  await issuedVerifier.context.close();

  const revoker = await staffContext(
    browser,
    "revoker",
    "compliance-revoker",
    "/revoke.html",
  );
  await revoker.page.getByLabel("Permit reference").fill(permitRef!);
  await revoker.page
    .getByLabel("Revocation category")
    .selectOption("public-safety");
  await revoker.page
    .getByLabel("Public reason")
    .fill("Fire safety clearance withdrawn after compliance inspection.");
  await captureScreenshot(revoker.page, "nairobi-compliance-desk");
  await revoker.page.getByRole("button", { name: "Revoke permit" }).click();
  await expect(revoker.page.getByRole("status")).toContainText(
    "Permit revoked",
  );

  const revokedVerifier = await inspectorVerifier(
    browser,
    `/verify.html?ref=${encodeURIComponent(permitRef!)}`,
  );
  await expect(
    revokedVerifier.page.getByText("REVOKED", { exact: true }),
  ).toBeVisible();
  await expect(
    revokedVerifier.page.getByText("Fire safety clearance withdrawn"),
  ).toBeVisible();
  await expect(
    revokedVerifier.page.getByText("Verified JWS signature"),
  ).toBeVisible();
  await assertNoUuids(revokedVerifier.page);
  await captureScreenshot(revokedVerifier.page, "nairobi-revoked-proof");

  await Promise.all([
    revokedVerifier.context.close(),
    revoker.context.close(),
    starehe.context.close(),
    other.context.close(),
    reviewer.context.close(),
    owner.context.close(),
  ]);
});

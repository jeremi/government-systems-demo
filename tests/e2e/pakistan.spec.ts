import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Page,
} from "@playwright/test";
import { readFile } from "node:fs/promises";

import {
  assertNoUuids,
  captureScreenshot,
  guardBrowser,
  readRunReport,
  signIn,
} from "./preview.js";

const report = readRunReport("PAKISTAN_RUN_REPORT");
const application = new URL(report.application);

test.describe.configure({ mode: "serial" });

async function session(
  browser: Browser,
  kind: "partner" | "editor" | "reviewer" | "validator",
  actor: string,
  path: "/" | "/editor.html" | "/review.html" | "/validate.html",
) {
  const context = await browser.newContext({
    deviceScaleFactor: 2,
    viewport: { width: 1440, height: 1050 },
    serviceWorkers: "block",
  });
  const checkNetwork = await guardBrowser(context, [application.origin]);
  const page = await signIn(context, report, kind, actor, path);
  return { context, page, checkNetwork };
}

async function close(
  open: Array<{ context: BrowserContext; checkNetwork: () => void }>,
) {
  for (const item of open) {
    item.checkNetwork();
    await item.context.close();
  }
}

async function refreshUntilTask(page: Page, stage: string) {
  const deadline = Date.now() + 30_000;
  const refresh = page.getByRole("button", { name: "Refresh inbox" });
  while (Date.now() < deadline) {
    await refresh.click();
    await expect(refresh).toBeEnabled();
    const task = page
      .locator('[data-testid="review-task"]')
      .filter({ hasText: stage });
    if ((await task.count()) > 0) return task.first();
    await page.waitForTimeout(400);
  }
  throw new Error(`Timed out waiting for ${stage}`);
}

async function loadCatalog(page: Page) {
  await expect(page.locator(".requirement-card")).toHaveCount(6);
  await expect(page.locator("#catalog-count")).toHaveText(
    "6 published requirements",
  );
}

async function clearCatalog(page: Page) {
  const clear = page.getByRole("button", { name: "Clear" });
  await clear.click();
  await expect(clear).toBeEnabled();
}

async function edition(page: Page, reference: string) {
  const card = page.locator(`[data-reference="${reference}"]`);
  await expect(card).toHaveCount(1);
  return (await card.locator("dd").nth(3).textContent())?.trim();
}

test("@gate8 caller-scoped catalog, safe export and live signed Evidence", async ({
  browser,
}) => {
  const open: Array<{ context: BrowserContext; checkNetwork: () => void }> = [];
  try {
    const partner = await session(browser, "partner", "partner", "/");
    open.push(partner);
    await loadCatalog(partner.page);
    await expect(
      partner.page.getByText("SRO-114(I)/2024", { exact: true }),
    ).toBeVisible();

    await partner.page.getByLabel("Jurisdiction").selectOption("PK-PB");
    await partner.page.getByRole("button", { name: "Apply filters" }).click();
    await expect(partner.page.locator(".requirement-card")).toHaveCount(2);
    await expect(partner.page.locator("#catalog-count")).toHaveText(
      "2 published requirements",
    );
    const csvPromise = partner.page.waitForEvent("download");
    await partner.page
      .getByRole("button", { name: "Download accessible CSV" })
      .click();
    const csvDownload = await csvPromise;
    expect(csvDownload.suggestedFilename()).toBe(
      "pakistan-regulatory-requirements.csv",
    );
    const csvPath = await csvDownload.path();
    expect(csvPath).not.toBeNull();
    const csv = await readFile(csvPath!, "utf8");
    expect(csv).toContain('"PRR-PB-RLCO-001"');
    expect(csv).toContain('"PRR-PB-RLCO-002"');
    expect(csv).not.toContain("PRR-ICT-RLCO-");

    const jsonPromise = partner.page.waitForEvent("download");
    await partner.page
      .getByRole("button", { name: "Download accessible JSON" })
      .click();
    const jsonDownload = await jsonPromise;
    expect(jsonDownload.suggestedFilename()).toBe(
      "pakistan-regulatory-requirements.json",
    );
    const jsonPath = await jsonDownload.path();
    expect(jsonPath).not.toBeNull();
    const exported = JSON.parse(await readFile(jsonPath!, "utf8"));
    expect(exported.count).toBe(2);
    expect(
      exported.items.map((item: { jurisdiction: string }) => item.jurisdiction),
    ).toEqual(["PK-PB", "PK-PB"]);

    await clearCatalog(partner.page);
    await loadCatalog(partner.page);

    await partner.page.getByLabel("Instrument").selectOption("licence");
    await partner.page.getByRole("button", { name: "Apply filters" }).click();
    await expect(partner.page.locator(".requirement-card")).toHaveCount(2);
    await expect(
      partner.page.locator('[data-reference="PRR-ICT-RLCO-001"]'),
    ).toBeVisible();
    await expect(
      partner.page.locator('[data-reference="PRR-PB-RLCO-001"]'),
    ).toBeVisible();
    await clearCatalog(partner.page);
    await loadCatalog(partner.page);

    const card = partner.page.locator('[data-reference="PRR-ICT-RLCO-001"]');
    await card.getByText("View requirement details and verify").click();
    await expect(card).toContainText(
      "Islamabad Capital Territory Administration",
    );
    await expect(card).toContainText("Pure Food Ordinance 1960");
    await expect(card).toContainText("Initial publication");
    await expect(card).toContainText("2024-03-01");
    await card.getByRole("button", { name: "Verify signed edition" }).click();
    await expect(card.locator('[data-testid="verified-proof"]')).toContainText(
      "Verified live ES256 signature · edition 1 · sha256:",
    );
    await assertNoUuids(partner.page);
    await captureScreenshot(partner.page, "pakistan-catalog-signed-edition");

    const outside = await session(browser, "partner", "outside-partner", "/");
    open.push(outside);
    await expect(outside.page.locator(".requirement-card")).toHaveCount(2);
    await expect(
      outside.page.getByText("PRR-ICT-RLCO-001", { exact: false }),
    ).toHaveCount(0);
    await expect(
      outside.page.locator('[data-reference="PRR-PB-RLCO-001"]'),
    ).toBeVisible();
    const crossJurisdictionProof = await outside.page.evaluate(async () => {
      const response = await fetch(
        "/api/functions/verify-requirement-edition",
        {
          method: "POST",
          headers: {
            Accept: "application/json",
            "Content-Type": "application/json",
            "Registry-Client": "page",
          },
          body: JSON.stringify({ reference: "PRR-ICT-RLCO-001" }),
        },
      );
      return { status: response.status, body: await response.json() };
    });
    expect(crossJurisdictionProof.status).toBe(404);
    expect(crossJurisdictionProof.body).not.toHaveProperty("proof");
    await assertNoUuids(outside.page);
  } finally {
    await close(open);
  }
});

test("@gate9 Gazette invariant, edition visibility and two-stage separation of duties", async ({
  browser,
}) => {
  const open: Array<{ context: BrowserContext; checkNetwork: () => void }> = [];
  try {
    const scenario = report.scenarios.find(
      (item) => item.id === "seed-national-regulatory-catalog",
    ) as
      | {
          result: string;
          steps?: Array<{ id: string; result: string; status: number }>;
        }
      | undefined;
    expect(scenario?.result).toBe("passed");
    expect(
      scenario?.steps?.find(
        (step) => step.id === "submit-blank-gazette-is-refused",
      ),
    ).toMatchObject({
      result: "passed",
      status: 422,
    });
    expect(
      scenario?.steps?.find(
        (step) => step.id === "submit-skipped-edition-is-refused",
      ),
    ).toMatchObject({
      result: "passed",
      status: 422,
    });
    const partner = await session(browser, "partner", "partner", "/");
    open.push(partner);
    await loadCatalog(partner.page);
    expect(await edition(partner.page, "PRR-ICT-RLCO-001")).toBe("1");

    const editor = await session(browser, "editor", "editor", "/editor.html");
    open.push(editor);
    await expect(editor.page.locator("#current-reference")).toHaveText(
      "PRR-ICT-RLCO-001",
    );
    await editor.page
      .getByRole("button", { name: "Freeze and submit amendment" })
      .click();
    await expect(editor.page.getByRole("alert")).toContainText(
      "Gazette reference is mandatory",
    );
    await expect(editor.page.locator("#proposal-confirmation")).toBeHidden();

    await editor.page.getByLabel(/Gazette reference/).fill("SRO-512(I)/2026");
    await editor.page
      .getByRole("button", { name: "Freeze and submit amendment" })
      .click();
    await expect(editor.page.locator("#proposal-confirmation")).toBeVisible();
    await expect(editor.page.getByRole("alert")).toContainText(
      "sent for independent technical review",
    );
    await captureScreenshot(editor.page, "pakistan-editor-gazette-amendment");

    await clearCatalog(partner.page);
    expect(await edition(partner.page, "PRR-ICT-RLCO-001")).toBe("1");

    const reviewer = await session(
      browser,
      "reviewer",
      "reviewer",
      "/review.html",
    );
    open.push(reviewer);
    let task = await refreshUntilTask(
      reviewer.page,
      "Technical review · 5 days",
    );
    await expect(task).toContainText("SRO-114(I)/2024");
    await expect(task).toContainText("SRO-512(I)/2026");
    await captureScreenshot(reviewer.page, "pakistan-technical-review-diff");
    await task.getByRole("button", { name: "Claim task" }).click();
    await expect(
      task.getByRole("button", { name: "Approve technical review" }),
    ).toBeEnabled();
    await task
      .getByLabel("Decision note")
      .fill("Gazette citation and legal basis checked.");
    await task
      .getByRole("button", { name: "Approve technical review" })
      .click();
    await expect(task.locator('[data-testid="decision-status"]')).toContainText(
      "AKTU validation is now required",
    );

    await clearCatalog(partner.page);
    expect(await edition(partner.page, "PRR-ICT-RLCO-001")).toBe("1");

    task = await refreshUntilTask(reviewer.page, "AKTU validation · 3 days");
    let refusal: { status: number; code?: string } | undefined;
    const claimEndpoint = "**/api/functions/claim-validation";
    await reviewer.page.route(claimEndpoint, async (route) => {
      const response = await route.fetch();
      const text = await response.text();
      refusal = {
        status: response.status(),
        code: (JSON.parse(text) as { code?: string }).code,
      };
      await route.fulfill({ response, body: text });
    });
    try {
      await task.getByRole("button", { name: "Claim task" }).click();
      await expect(
        task.locator('[data-testid="decision-status"]'),
      ).toContainText("409 Separation of duties");
    } finally {
      await reviewer.page.unroute(claimEndpoint);
    }
    expect(refusal?.status).toBe(409);
    expect(refusal?.code).toBe("review.separation-of-duties");
    await captureScreenshot(reviewer.page, "pakistan-separation-of-duties");

    const validator = await session(
      browser,
      "validator",
      "validator",
      "/validate.html",
    );
    open.push(validator);
    const validation = await refreshUntilTask(
      validator.page,
      "AKTU validation · 3 days",
    );
    await captureScreenshot(validator.page, "pakistan-aktu-validation");
    await validation.getByRole("button", { name: "Claim task" }).click();
    await expect(
      validation.getByRole("button", { name: "Validate publication" }),
    ).toBeEnabled();
    await validation
      .getByLabel("Decision note")
      .fill("Independent publication validation completed.");
    await validation
      .getByRole("button", { name: "Validate publication" })
      .click();
    await expect(
      validation.locator('[data-testid="decision-status"]'),
    ).toContainText("Publication validated");

    const deadline = Date.now() + 30_000;
    while (Date.now() < deadline) {
      await clearCatalog(partner.page);
      if ((await edition(partner.page, "PRR-ICT-RLCO-001")) === "2") break;
      await partner.page.waitForTimeout(400);
    }
    expect(await edition(partner.page, "PRR-ICT-RLCO-001")).toBe("2");
    const amended = partner.page.locator('[data-reference="PRR-ICT-RLCO-001"]');
    await expect(amended).toContainText("SRO-512(I)/2026");
    await amended.getByText("View requirement details and verify").click();
    await amended
      .getByRole("button", { name: "Verify signed edition" })
      .click();
    await expect(
      amended.locator('[data-testid="verified-proof"]'),
    ).toContainText("Verified live ES256 signature · edition 2 · sha256:");
    await assertNoUuids(partner.page);
  } finally {
    await close(open);
  }
});

import assert from "node:assert/strict";
import { appendFileSync, readFileSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { expect, type BrowserContext, type Page } from "@playwright/test";

export interface RunReport {
  schema_version: "registry.rstack.dev.v1";
  status: "ready";
  run_id: string;
  application: string;
  products: { breg: string; casework: string; evidence: string };
  runtimeConfigs: { session: string; evidence: string };
  signInAs: string[];
  externalSignIns?: { kind: string; signIn: string; replaces: string }[];
  scenarios: { id: string; result: string }[];
}

export function readRunReport(
  variable: "NAIROBI_RUN_REPORT" | "PAKISTAN_RUN_REPORT",
): RunReport {
  const filename = process.env[variable];
  assert.ok(
    filename && isAbsolute(filename),
    `${variable} must name a private run report`,
  );
  const report = JSON.parse(readFileSync(filename, "utf8"));
  assert.equal(report.schema_version, "registry.rstack.dev.v1");
  assert.equal(report.status, "ready");
  assert.equal(
    report.previewActors,
    undefined,
    "Expected one application address",
  );
  assert.ok(report.runtimeConfigs.session, "Expected Registry Session");
  assert.ok(report.products.evidence, "Expected managed Registry Evidence");
  assert.ok(report.scenarios.length, "Expected configured startup journeys");
  for (const scenario of report.scenarios)
    assert.equal(scenario.result, "passed", scenario.id);
  const url = new URL(report.application);
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.protocol, "http:");
  return report;
}

const uuid = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

function record(observation: Record<string, string>) {
  const file = process.env.DEMO_BROWSER_RECEIPT;
  if (file)
    appendFileSync(file, JSON.stringify(observation) + "\n", { mode: 0o600 });
}

export async function assertNoUuids(page: Page): Promise<void> {
  await expect(page.locator("body")).not.toContainText(uuid, {
    useInnerText: true,
  });
  const { origin, pathname } = new URL(page.url());
  record({ kind: "dom", origin, pathname });
}

/** Stop unexpected requests and fail if the browser attempted any. */
export async function guardBrowser(
  context: BrowserContext,
  _origins?: string[],
): Promise<() => void> {
  const blocked = new Set<string>();
  record({ kind: "network-guard" });
  await context.route(
    (url) => url.protocol !== "http:" || url.hostname !== "127.0.0.1",
    async (route) => {
      const { origin } = new URL(route.request().url());
      blocked.add(origin);
      record({ kind: "external-request", origin });
      await route.abort("blockedbyclient");
    },
  );
  const check = () =>
    expect([...blocked], "External runtime requests").toEqual([]);
  context.once("close", check);
  return check;
}

export async function signIn(
  context: BrowserContext,
  report: RunReport,
  kind: string,
  actor: string,
  path: string,
): Promise<Page> {
  assert.ok(
    report.signInAs.includes(actor),
    `Preview actor ${actor} is missing`,
  );
  const external = report.externalSignIns?.find((item) => item.kind === kind);
  const origin = new URL(report.application).origin;
  const url = new URL(external?.signIn ?? "/session/sign-in", origin);
  assert.equal(url.origin, origin);
  assert.equal(url.pathname, "/session/sign-in");
  url.searchParams.set("return", path);
  const page = await context.newPage();
  await page.goto(url.href);
  await page.locator(`input[name="identity"][value="${actor}"]`).check();
  await Promise.all([
    page.waitForURL(
      (current) => current.origin === origin && current.pathname === path,
    ),
    page.getByRole("button", { name: "Sign in", exact: true }).click(),
  ]);
  const me = await context.request.get(new URL("/session/me", origin).href);
  expect(me.status()).toBe(200);
  if (external) expect((await me.json()).signIn).toBe(kind);
  await assertNoUuids(page);
  return page;
}

export async function captureScreenshot(
  page: Page,
  name: string,
): Promise<void> {
  await assertNoUuids(page);
  const directory = process.env.DEMO_SCREENSHOTS;
  if (!directory) return;
  assert.ok(
    isAbsolute(directory) && /^[a-z0-9-]+$/.test(name),
    "Invalid screenshot destination",
  );
  await mkdir(directory, { recursive: true });
  await page.evaluate(() => {
    (document.activeElement as HTMLElement | null)?.blur();
    window.scrollTo(0, 0);
  });
  await page.screenshot({
    path: join(directory, `${name}.png`),
    animations: "disabled",
    fullPage: true,
  });
}

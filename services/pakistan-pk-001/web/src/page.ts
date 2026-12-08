import { Transport } from "@registrystack/client/core";
import { Client as CaseworkClient } from "@registrystack/client/products/casework";
import { caseworkCommands } from "@registrystack/client/tasks";
import { createRegistryClient } from "../../generated/service.js";
import { functions } from "../../generated/routes.js";

type Json = Record<string, unknown>;
const registry = createRegistryClient();
const casework = new CaseworkClient(
  new Transport({ baseUrl: "/registry/casework" }),
);
const listPublished = functions.attempt("list-published-requirements");
const verifyEdition = functions.attempt("verify-requirement-edition");

function element<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`The page needs #${id}`);
  return node as T;
}
function value(node: unknown, ...path: string[]): unknown {
  return path.reduce<unknown>(
    (current, key) =>
      typeof current === "object" && current !== null
        ? (current as Json)[key]
        : undefined,
    node,
  );
}
function text(
  form: FormData,
  name: string,
  maximumLength: number,
): string | undefined {
  const raw = form.get(name);
  if (typeof raw !== "string") return undefined;
  const result = raw.trim();
  return result && result.length <= maximumLength ? result : undefined;
}
function show(message: string, kind: "error" | "notice" = "error") {
  const node = element("message");
  node.className = kind;
  node.textContent = message;
}
async function actor(): Promise<string> {
  const answer = await fetch("/session/me", {
    credentials: "same-origin",
    headers: { Accept: "application/json", "Registry-Client": "page" },
  });
  if (!answer.ok) throw new Error("The signed-in session is unavailable.");
  const body = (await answer.json()) as {
    claims?: { rstack_dev_actor?: unknown };
  };
  return typeof body.claims?.rstack_dev_actor === "string"
    ? body.claims.rstack_dev_actor
    : "";
}

function renderRequirement(row: Json): HTMLElement {
  const card = document.createElement("article");
  card.className = "requirement-card";
  card.dataset.reference = String(row.reference ?? "");
  const heading = document.createElement("h3");
  heading.textContent = String(row.title ?? "");
  const reference = document.createElement("p");
  reference.className = "eyebrow";
  reference.textContent = `${String(row.reference ?? "")} · ${String(row.jurisdiction ?? "")}`;
  const summary = document.createElement("p");
  summary.textContent = String(row.summary ?? "");
  const facts = document.createElement("dl");
  facts.className = "facts";
  for (const [label, content] of [
    ["Instrument", row.instrumentType],
    ["Sector", row.sector],
    ["Gazette", row.gazetteReference],
    ["Edition", row.edition],
    ["Statutory SLA", `${String(row.statutorySlaDays ?? "")} days`],
    ["Fee", `PKR ${Number(row.complianceFeePkr ?? 0).toLocaleString("en-PK")}`],
  ] as Array<[string, unknown]>) {
    const wrapper = document.createElement("div");
    const term = document.createElement("dt");
    const detail = document.createElement("dd");
    term.textContent = label;
    detail.textContent = String(content ?? "");
    wrapper.append(term, detail);
    facts.append(wrapper);
  }
  const verify = document.createElement("button");
  verify.type = "button";
  verify.className = "secondary";
  verify.dataset.action = "verify-edition";
  verify.textContent = "Verify signed edition";
  const proof = document.createElement("p");
  proof.className = "proof";
  proof.setAttribute("role", "status");
  verify.addEventListener("click", async () => {
    verify.disabled = true;
    proof.textContent = "Verifying the live registry signature…";
    const answer = await verifyEdition({
      body: { reference: row.reference },
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
    });
    if (!answer.ok) {
      proof.textContent = "The signed edition could not be verified.";
      verify.disabled = false;
      return;
    }
    const result = answer.data as Json;
    const signed = result.proof as Json;
    if (
      signed?.verified !== true ||
      signed.alg !== "ES256" ||
      result.reference !== row.reference ||
      result.edition !== row.edition ||
      typeof signed.digest !== "string" ||
      !signed.digest.startsWith("sha256:")
    ) {
      proof.textContent = "The signed edition could not be verified.";
      verify.disabled = false;
      return;
    }
    proof.dataset.testid = "verified-proof";
    proof.textContent = `Verified live ES256 signature · edition ${String(result.edition)} · ${String(signed.digest)}`;
  });
  const details = document.createElement("details");
  details.className = "detail-drawer";
  const detailsToggle = document.createElement("summary");
  detailsToggle.textContent = "View requirement details and verify";
  const detailsList = document.createElement("dl");
  detailsList.className = "detail-list";
  for (const [label, content] of [
    ["Reference", row.reference],
    ["Title", row.title],
    ["Issuing agency", row.issuingAgency],
    ["Full summary", row.summary],
    ["Legal basis", row.legalBasis],
    ["Effective date", row.effectiveDate],
    ["Last change reason", row.lastChangeReason],
  ] as Array<[string, unknown]>) {
    const term = document.createElement("dt");
    const detail = document.createElement("dd");
    term.textContent = label;
    detail.textContent = String(content ?? "");
    detailsList.append(term, detail);
  }
  details.append(detailsToggle, detailsList, verify, proof);
  card.append(reference, heading, summary, facts, details);
  return card;
}

async function catalog() {
  const form = element<HTMLFormElement>("catalog-filters");
  const clear = element<HTMLButtonElement>("clear-filters");
  const apply = form.querySelector<HTMLButtonElement>('button[type="submit"]');
  const results = element("catalog-results");
  const load = async () => {
    clear.disabled = true;
    if (apply) apply.disabled = true;
    results.inert = true;
    show("");
    try {
      const query = new URLSearchParams();
      const data = new FormData(form);
      for (const key of ["query", "jurisdiction", "instrument", "sector"]) {
        const item = text(data, key, 80);
        if (item) query.set(key, item);
      }
      const answer = await listPublished({
        method: "GET",
        query: Object.fromEntries(query),
        headers: { Accept: "application/json" },
      });
      if (!answer.ok) throw new Error("The published catalog is unavailable.");
      const body = answer.data as { count: number; items: Json[] };
      element("catalog-count").textContent =
        `${body.count} published requirement${body.count === 1 ? "" : "s"}`;
      results.replaceChildren(...body.items.map(renderRequirement));
    } catch {
      show("The published catalog is unavailable. Try the filters again.");
    } finally {
      results.inert = false;
      if (apply) apply.disabled = false;
      clear.disabled = false;
    }
  };
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!clear.disabled) void load();
  });
  clear.addEventListener("click", () => {
    form.reset();
    void load();
  });
  const download = async (format: "csv" | "json") => {
    const query = new URLSearchParams({ format });
    const data = new FormData(form);
    for (const key of ["query", "jurisdiction", "instrument", "sector"]) {
      const item = text(data, key, 80);
      if (item) query.set(key, item);
    }
    const response = await fetch(
      `/api/functions/export-requirements?${query}`,
      {
        credentials: "same-origin",
        headers: {
          Accept: format === "csv" ? "text/csv" : "application/json",
          "Registry-Client": "page",
        },
      },
    );
    if (!response.ok)
      throw new Error("The accessible-results export is unavailable.");
    const objectUrl = URL.createObjectURL(await response.blob());
    const link = document.createElement("a");
    link.href = objectUrl;
    link.download = `pakistan-regulatory-requirements.${format}`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 0);
  };
  element<HTMLButtonElement>("export-csv").addEventListener(
    "click",
    () =>
      void download("csv").catch(() => show("The CSV export is unavailable.")),
  );
  element<HTMLButtonElement>("export-json").addEventListener(
    "click",
    () =>
      void download("json").catch(() =>
        show("The JSON export is unavailable."),
      ),
  );
  await load();
}

async function editor() {
  const records = await registry.requirements.list("requirement", {
    accessProfile: "requirement-editor",
  });
  const record = records.items.find(
    (item) => item.data.reference === "PRR-ICT-RLCO-001",
  );
  if (!record) throw new Error("The seeded requirement is unavailable.");
  const current = record.data as Json;
  element("current-reference").textContent = String(current.reference);
  element("current-edition").textContent = String(current.edition);
  element("current-gazette").textContent = String(current.gazetteReference);
  element<HTMLInputElement>("edition").value = String(
    Number(current.edition) + 1,
  );
  const form = element<HTMLFormElement>("correction");
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    show("");
    const data = new FormData(form);
    const gazetteReference = text(data, "gazetteReference", 80);
    const summary = text(data, "summary", 500);
    const legalBasis = text(data, "legalBasis", 300);
    const effectiveDate = text(data, "effectiveDate", 10);
    const lastChangeReason = text(data, "lastChangeReason", 300);
    const edition = Number(data.get("edition"));
    const complianceFeePkr = Number(data.get("complianceFeePkr"));
    const statutorySlaDays = Number(data.get("statutorySlaDays"));
    if (!gazetteReference) {
      show("Gazette reference is mandatory. The amendment was not submitted.");
      return;
    }
    if (
      !summary ||
      !legalBasis ||
      !effectiveDate ||
      !lastChangeReason ||
      !Number.isSafeInteger(edition) ||
      !Number.isSafeInteger(complianceFeePkr) ||
      !Number.isSafeInteger(statutorySlaDays)
    ) {
      show("Complete every publication field within its stated limits.");
      return;
    }
    try {
      const commands = registry.requirements.proposalsAs("requirement-editor");
      const draft = await commands.start("correct-published-requirement", {
        requirementId: record.id,
        summary,
        edition,
        currentEdition: Number(current.edition),
        effectiveDate,
        legalBasis,
        gazetteReference,
        complianceFeePkr,
        statutorySlaDays,
        lastChangeReason,
      });
      const submitted = await commands.submit(draft);
      element("proposal-reference").textContent = String(current.reference);
      element("proposal-status").textContent = submitted.status;
      element("proposal-confirmation").hidden = false;
      show(
        "Amendment frozen and sent for independent technical review.",
        "notice",
      );
    } catch {
      show(
        "The amendment could not be submitted. Review the publication fields and try again.",
      );
    }
  });
}

function contextValue(context: unknown, key: string): string {
  return String(
    value(context, "context", "projection", "display", key) ??
      value(context, "context", "snapshot", key) ??
      "",
  );
}
function statusCode(error: unknown): number | undefined {
  for (const path of [
    ["status"],
    ["response", "status"],
    ["problem", "status"],
  ]) {
    const found = value(error, ...path);
    if (typeof found === "number") return found;
  }
  return undefined;
}
async function claimReviewTask(task: { taskId: string; revision: number }) {
  try {
    const response = await fetch(
      `/registry/casework/v1/review-tasks/${encodeURIComponent(task.taskId)}/claim?accessProfile=requirement-reviewer`,
      {
        method: "POST",
        credentials: "same-origin",
        headers: {
          Accept: "application/json",
          "If-Match": `"${task.revision}"`,
          "Idempotency-Key": `pakistan-review-claim-${task.taskId}-${task.revision}`,
          "Registry-Client": "page",
        },
        signal: AbortSignal.timeout(2500),
      },
    );
    const body = (await response.json()) as Json;
    if (!response.ok) throw { status: response.status, problem: body };
    return body;
  } catch (error) {
    const holdings = await caseworkCommands(casework, {
      accessProfile: "requirement-reviewer",
    }).holdings({ queue: "requirement-reviews" });
    const held = holdings.items.find((item) => item.taskId === task.taskId);
    if (held) return held;
    throw error;
  }
}
async function review(role: "reviewer" | "validator") {
  const reviews = caseworkCommands(casework, {
    accessProfile: "requirement-reviewer",
  });
  const refresh = async () => {
    show("");
    const answer = await reviews.inbox({ queue: "requirement-reviews" });
    const tasks = [
      ...new Map(answer.items.map((task) => [task.taskId, task])).values(),
    ].filter(
      (task) => role === "reviewer" || task.stageId === "aktu-validation",
    );
    const list = element("tasks");
    list.replaceChildren();
    element("empty-inbox").hidden = tasks.length > 0;
    for (const task of tasks) {
      const context = await reviews.context(task.taskId);
      let currentTask = task;
      const item = document.createElement("article");
      item.className = "review-card";
      item.dataset.testid = "review-task";
      const heading = document.createElement("h2");
      heading.textContent = contextValue(context, "reference");
      const sla = document.createElement("span");
      sla.className = "sla-badge";
      sla.textContent =
        task.stageId === "technical-review"
          ? "Technical review · 5 days"
          : "AKTU validation · 3 days";
      const diff = document.createElement("div");
      diff.className = "diff-grid";
      for (const [label, before, after] of [
        ["Edition", "currentEdition", "proposedEdition"],
        ["Summary", "currentSummary", "proposedSummary"],
        ["Gazette", "currentGazetteReference", "proposedGazetteReference"],
        ["Legal basis", "currentLegalBasis", "proposedLegalBasis"],
        ["Fee (PKR)", "currentComplianceFeePkr", "proposedComplianceFeePkr"],
        ["SLA days", "currentStatutorySlaDays", "proposedStatutorySlaDays"],
      ] as const) {
        const block = document.createElement("section");
        const title = document.createElement("h3");
        title.textContent = label;
        const oldValue = document.createElement("p");
        const newValue = document.createElement("p");
        oldValue.textContent = `Current: ${contextValue(context, before)}`;
        newValue.textContent = `Proposed: ${contextValue(context, after)}`;
        block.append(title, oldValue, newValue);
        diff.append(block);
      }
      const note = document.createElement("textarea");
      note.placeholder = "Decision note";
      note.setAttribute("aria-label", "Decision note");
      const claim = document.createElement("button");
      claim.type = "button";
      claim.dataset.action = "claim";
      claim.textContent = "Claim task";
      const approve = document.createElement("button");
      approve.type = "button";
      approve.dataset.action = "approve";
      approve.disabled = true;
      approve.textContent =
        role === "reviewer"
          ? "Approve technical review"
          : "Validate publication";
      const reject = document.createElement("button");
      reject.type = "button";
      reject.dataset.action = "reject";
      reject.disabled = true;
      reject.className = "secondary";
      reject.textContent =
        role === "reviewer" ? "Return correction" : "Reject publication";
      const result = document.createElement("p");
      result.dataset.testid = "decision-status";
      claim.addEventListener("click", async () => {
        claim.disabled = true;
        try {
          if (task.stageId === "aktu-validation") {
            const response = await fetch("/api/functions/claim-validation", {
              method: "POST",
              credentials: "same-origin",
              headers: {
                Accept: "application/json",
                "Content-Type": "application/json",
                "Idempotency-Key": `claim-validation-${task.taskId}`,
                "Registry-Client": "page",
              },
              body: JSON.stringify({ taskId: task.taskId }),
            });
            const body = (await response.json()) as Json;
            if (!response.ok) {
              const separation =
                response.status === 409 &&
                body.code === "review.separation-of-duties";
              const message = String(body.detail ?? "");
              result.textContent = separation
                ? `409 Separation of duties: ${message || "the technical reviewer cannot validate the same amendment."}`
                : `Task claim refused (${response.status}).`;
              result.className = "error";
              return;
            }
            currentTask = body as typeof currentTask;
          } else
            currentTask = (await claimReviewTask(
              currentTask,
            )) as typeof currentTask;
          claim.textContent = "Claimed";
          approve.disabled = false;
          reject.disabled = false;
        } catch (error) {
          const code = statusCode(error);
          result.textContent = `Task claim refused${code ? ` (${code})` : ""}.`;
          result.className = "error";
        }
      });
      approve.addEventListener("click", async () => {
        approve.disabled = true;
        try {
          await reviews.decide(currentTask, {
            type: "approve",
            outcome: "approved",
            publicReason: note.value.trim() || undefined,
          });
          result.textContent =
            task.stageId === "technical-review"
              ? "Technical review approved. AKTU validation is now required."
              : "Publication validated. The committed catalog can now advance.";
          result.className = "notice";
        } catch (error) {
          result.textContent = `Decision refused${statusCode(error) ? ` (${statusCode(error)})` : ""}.`;
          result.className = "error";
        }
      });
      reject.addEventListener("click", async () => {
        const decisionNote = note.value.trim();
        if (!decisionNote) {
          result.textContent =
            "Add a decision note before returning this correction.";
          result.className = "error";
          return;
        }
        reject.disabled = true;
        try {
          await reviews.decide(currentTask, {
            type: "reject",
            outcome: "rejected",
            reason: decisionNote,
            publicReason: decisionNote,
          });
          result.textContent =
            "Correction returned with a recorded decision note.";
          result.className = "notice";
        } catch (error) {
          result.textContent = `Decision refused${statusCode(error) ? ` (${statusCode(error)})` : ""}.`;
          result.className = "error";
          reject.disabled = false;
        }
      });
      item.append(heading, sla, diff, note, claim, approve, reject, result);
      list.append(item);
    }
  };
  const refreshButton = element<HTMLButtonElement>("refresh-tasks");
  const inbox = element("tasks");
  const refreshInbox = async () => {
    refreshButton.disabled = true;
    inbox.inert = true;
    try {
      await refresh();
    } catch {
      show("The review inbox could not be loaded. Refresh it to try again.");
    } finally {
      inbox.inert = false;
      refreshButton.disabled = false;
    }
  };
  refreshButton.addEventListener("click", () => void refreshInbox());
  await refreshInbox();
}

async function start() {
  const name = await actor();
  element("actor").textContent = name.replace("-", " ");
  if (location.pathname === "/" || location.pathname === "/index.html")
    await catalog();
  else if (location.pathname === "/editor.html") await editor();
  else if (location.pathname === "/review.html") await review("reviewer");
  else if (location.pathname === "/validate.html") await review("validator");
}
start().catch((error: unknown) =>
  show(error instanceof Error ? error.message : "This page could not start."),
);

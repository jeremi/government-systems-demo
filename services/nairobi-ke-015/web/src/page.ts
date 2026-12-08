import { Transport } from "@registrystack/client/core";
import { Client as CaseworkClient } from "@registrystack/client/products/casework";
import { caseworkCommands, type ReviewTask } from "@registrystack/client/tasks";
import * as QRCode from "qrcode";

import { functions } from "../../generated/routes.js";
import { createRegistryClient } from "../../generated/service.js";

type Json = Record<string, unknown>;

interface DashboardItem {
  permitRef: string;
  billRef?: string;
  businessName: string;
  ubpReference: string;
  office: string;
  category: string;
  status: "approved_awaiting_payment" | "issued" | "revoked";
  feeAmountMinor: number;
  currency: string;
  currencyScale: number;
  billStatus?: "due" | "attempt_pending" | "paid";
  attemptCount: number;
  paymentReceiptRef?: string;
  validFrom?: string;
  validUntil?: string;
  revocationCategory?: string;
  revocationReason?: string;
}

interface DashboardApplication {
  applicationRef: string;
  state: string;
  status: string;
  businessName: string;
  office: string;
  category: string;
}

interface Dashboard {
  items: DashboardItem[];
  applications: DashboardApplication[];
}

interface VerifiedPermit {
  verdict: "VALID_ISSUED" | "REVOKED" | "UNPAID_NOT_ISSUED" | "NOT_FOUND";
  permit: {
    permitReference: string;
    businessName: string;
    ubpReference: string;
    category: string;
    office: string;
    status: string;
    validFrom?: string;
    validUntil?: string;
    revocationReason?: string;
  } | null;
  proof: {
    verified: boolean;
    algorithm: string;
    keyId: string;
    signedAt: string;
    tokenPreview: string;
    redactedFields: string[];
  } | null;
}

const categories: Record<string, string> = {
  "general-retail": "General retail alcoholic drink licence",
  "restaurant-hotel": "Hotel or restaurant alcoholic drink licence",
  "supermarket-off": "Supermarket or wines and spirits off-licence",
  "temporary-event": "Occasional or temporary event licence",
};

const offices: Record<string, string> = {
  langata: "Lang'ata",
  starehe: "Starehe",
  westlands: "Westlands",
};

const uuidPattern =
  /[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/giu;
const { permits } = createRegistryClient();
const reviews = caseworkCommands(
  new CaseworkClient(new Transport({ baseUrl: "/registry/casework" })),
);
const submitPermitApplication = functions.attempt("submit-permit-application");
const permitDashboard = functions.attempt("permit-dashboard");
const startFeePayment = functions.attempt("start-fee-payment");
const confirmFeePayment = functions.attempt("confirm-fee-payment");
const verifyPermit = functions.attempt("verify-permit-qr");

function element<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`The page needs #${id}`);
  return node as T;
}

function field(value: unknown, ...path: string[]): unknown {
  return path.reduce<unknown>(
    (node, key) =>
      typeof node === "object" && node !== null
        ? (node as Json)[key]
        : undefined,
    value,
  );
}

function text(
  value: FormDataEntryValue | null,
  maximumLength: number,
): string | undefined {
  if (typeof value !== "string") return undefined;
  const bounded = value.trim();
  return bounded.length > 0 && bounded.length <= maximumLength
    ? bounded
    : undefined;
}

function safeIdentifier(value: string): string {
  return value.replace(
    uuidPattern,
    (identifier) => `hidden-${identifier.slice(-8)}`,
  );
}

function displayOffice(value: string): string {
  return offices[value] ?? value;
}

function displayCategory(value: string): string {
  return categories[value] ?? value;
}

function formatMinor(amount: number, currency: string, scale: number): string {
  const digits = String(Math.trunc(amount)).padStart(scale + 1, "0");
  const whole = digits.slice(0, -scale || undefined);
  const fraction = scale === 0 ? "" : `.${digits.slice(-scale)}`;
  return `${currency} ${whole.replace(/\B(?=(\d{3})+(?!\d))/gu, ",")}${fraction}`;
}

function setBusy(button: HTMLButtonElement, busy: boolean, busyLabel: string) {
  if (busy) button.dataset.label = button.textContent ?? "";
  button.disabled = busy;
  button.textContent = busy
    ? busyLabel
    : (button.dataset.label ?? button.textContent);
}

function showError(message: string) {
  element("error").textContent = message;
}

function showStatus(message: string) {
  element("status").textContent = message;
}

async function sessionKind(expected: string) {
  const response = await fetch("/session/me", {
    headers: { Accept: "application/json", "Registry-Client": "page" },
  });
  if (!response.ok || field(await response.json(), "signIn") !== expected) {
    throw new Error("session-kind");
  }
  element<HTMLFormElement>("sign-out").hidden = false;
}

function statusLabel(item: DashboardItem): string {
  if (item.status === "issued") return "Permit issued";
  if (item.status === "revoked") return "Permit revoked";
  if (item.billStatus === "attempt_pending")
    return "Payment confirmation pending";
  return "Fee due";
}

async function applicant() {
  await sessionKind("esignet-applicant");
  element("actor").textContent = "Applicant portal · eSignet stand-in";
  element("applicant").hidden = false;
  const form = element<HTMLFormElement>("application-form");
  const formPanel = element("application-panel");
  const submit = element<HTMLButtonElement>("submit-application");
  const permitList = element("permit-list");
  const applicationList = element("application-list");

  element<HTMLButtonElement>("new-application").addEventListener(
    "click",
    () => {
      formPanel.hidden = false;
      element<HTMLInputElement>("business-name").focus();
    },
  );
  element<HTMLButtonElement>("cancel-application").addEventListener(
    "click",
    () => {
      form.reset();
      formPanel.hidden = true;
    },
  );

  async function pay(permitRef: string, button: HTMLButtonElement) {
    showError("");
    setBusy(button, true, "Opening secure checkout…");
    try {
      const answer = await startFeePayment({ body: { permitRef } });
      const checkoutUrl = field(answer.data, "checkoutUrl");
      if (!answer.ok || typeof checkoutUrl !== "string")
        throw new Error("start-payment");
      const target = new URL(checkoutUrl);
      if (
        target.origin !== "http://127.0.0.1:8008" ||
        !target.pathname.startsWith("/pay/")
      ) {
        throw new Error("checkout-origin");
      }
      sessionStorage.setItem("nairobi.pendingPermitRef", permitRef);
      location.assign(target.href);
    } catch {
      showError(
        "We could not open the payment simulator. Try again without changing this bill.",
      );
      setBusy(button, false, "");
    }
  }

  async function renderPermit(item: DashboardItem) {
    const article = document.createElement("article");
    article.className = "permit-card";
    article.dataset.permit = "";

    const top = document.createElement("div");
    top.className = "card-heading";
    const identity = document.createElement("div");
    const reference = document.createElement("p");
    reference.className = "reference";
    reference.dataset.permitReference = "";
    reference.textContent = item.permitRef;
    const heading = document.createElement("h3");
    heading.textContent = item.businessName;
    identity.append(reference, heading);
    const badge = document.createElement("strong");
    badge.className = `status-badge status-${item.status.replaceAll("_", "-")}`;
    badge.textContent = statusLabel(item);
    top.append(identity, badge);

    const summary = document.createElement("dl");
    summary.className = "summary-grid";
    summary.append(
      detail("Unified business permit", item.ubpReference),
      detail("Sub-county", displayOffice(item.office)),
      detail("Licence category", displayCategory(item.category)),
      detail(
        "Assessed fee",
        formatMinor(item.feeAmountMinor, item.currency, item.currencyScale),
      ),
    );
    article.append(top, summary);

    if (item.billRef) {
      const bill = document.createElement("p");
      bill.className = "bill-line";
      bill.dataset.billReference = item.billRef;
      bill.textContent = `Invoice ${item.billRef}`;
      article.append(bill);
    }

    if (item.status === "approved_awaiting_payment") {
      const progress = document.createElement("ol");
      progress.className = "permit-progress";
      for (const [label, state] of [
        ["Submitted", "complete"],
        ["Premises vetted", "complete"],
        ["Fee due", "current"],
        ["Permit", "waiting"],
      ]) {
        const step = document.createElement("li");
        step.className = state;
        step.textContent = label;
        progress.append(step);
      }
      const button = document.createElement("button");
      button.type = "button";
      button.textContent =
        item.attemptCount > 0
          ? "Retry payment"
          : `Pay ${formatMinor(item.feeAmountMinor, item.currency, item.currencyScale)}`;
      button.addEventListener("click", () => void pay(item.permitRef, button));
      article.append(progress, button);
    }

    if (item.status === "issued") {
      const receipt = document.createElement("p");
      receipt.className = "receipt";
      receipt.textContent = `${item.paymentReceiptRef ?? "Receipt recorded"} · ${formatMinor(item.feeAmountMinor, item.currency, item.currencyScale)} paid`;
      const licence = document.createElement("section");
      licence.className = "digital-permit";
      const licenceCopy = document.createElement("div");
      licenceCopy.innerHTML = `<p class="eyebrow">Digital liquor licence</p><h4></h4>`;
      const licenceHeading = licenceCopy.querySelector("h4");
      if (licenceHeading) licenceHeading.textContent = item.permitRef;
      licenceCopy.append(
        detailList("Establishment", item.businessName),
        detailList("Category", displayCategory(item.category)),
        detailList(
          "Valid",
          `${item.validFrom ?? "Recorded"} to ${item.validUntil ?? "Recorded"}`,
        ),
      );
      const qr = document.createElement("div");
      qr.className = "permit-qr";
      const verifyUrl = new URL("/verify.html", location.origin);
      verifyUrl.searchParams.set("ref", item.permitRef);
      qr.innerHTML = await QRCode.toString(verifyUrl.href, {
        type: "svg",
        errorCorrectionLevel: "M",
        margin: 1,
        width: 168,
      });
      qr.setAttribute("aria-label", `QR code for permit ${item.permitRef}`);
      qr.setAttribute("role", "img");
      const verifyLink = document.createElement("a");
      verifyLink.href = `${verifyUrl.pathname}${verifyUrl.search}`;
      verifyLink.textContent = "Open public permit verifier";
      qr.append(verifyLink);
      licence.append(licenceCopy, qr);
      article.append(receipt, licence);
    }

    if (item.status === "revoked") {
      const warning = document.createElement("div");
      warning.className = "revoked-notice";
      const title = document.createElement("strong");
      title.textContent = "This permit is revoked";
      const reason = document.createElement("p");
      reason.textContent =
        item.revocationReason ??
        "See the public verifier for the current status.";
      const link = document.createElement("a");
      link.href = `/verify.html?ref=${encodeURIComponent(item.permitRef)}`;
      link.textContent = "Open public permit verifier";
      warning.append(title, reason, link);
      article.append(warning);
    }
    permitList.append(article);
  }

  async function refreshDashboard() {
    showError("");
    const answer = await permitDashboard({ method: "GET" });
    if (!answer.ok) throw new Error("dashboard");
    const dashboard = answer.data as Dashboard;
    applicationList.replaceChildren();
    permitList.replaceChildren();
    for (const application of dashboard.applications) {
      const row = document.createElement("article");
      row.className = "application-row";
      const heading = document.createElement("h3");
      heading.textContent = application.businessName;
      const reference = document.createElement("p");
      reference.className = "reference";
      reference.textContent = application.applicationRef;
      const state = document.createElement("strong");
      state.className = "status-badge status-in-review";
      state.textContent =
        application.status === "rejected" ? "Not approved" : "In review";
      row.append(reference, heading, state);
      applicationList.append(row);
    }
    for (const item of dashboard.items) await renderPermit(item);
    element("application-empty").hidden = dashboard.applications.length > 0;
    element("permit-empty").hidden = dashboard.items.length > 0;
  }

  element<HTMLButtonElement>("refresh-dashboard").addEventListener(
    "click",
    () => {
      void refreshDashboard().catch(() =>
        showError("We could not refresh your permits."),
      );
    },
  );

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    showError("");
    const data = new FormData(form);
    const body = {
      businessName: text(data.get("businessName"), 160),
      kraPin: text(data.get("kraPin"), 20),
      contactPhone: text(data.get("contactPhone"), 30),
      ubpReference: text(data.get("ubpReference"), 40),
      premiseAddress: text(data.get("premiseAddress"), 240),
      office: data.get("office"),
      category: data.get("category"),
      operatingHours: text(data.get("operatingHours"), 100),
      fireClearanceRef: text(data.get("fireClearanceRef"), 60),
      healthClearanceRef: text(data.get("healthClearanceRef"), 60),
    };
    if (
      Object.values(body).some(
        (value) => typeof value !== "string" || value.length === 0,
      )
    ) {
      showError("Complete every application field within the stated limits.");
      return;
    }
    setBusy(submit, true, "Submitting…");
    try {
      const answer = await submitPermitApplication({ body });
      const applicationRef = field(answer.data, "applicationRef");
      if (!answer.ok || typeof applicationRef !== "string")
        throw new Error("submission");
      form.reset();
      formPanel.hidden = true;
      showStatus(`Application submitted. Track it as ${applicationRef}.`);
      await refreshDashboard();
    } catch {
      showError(
        "We could not confirm the application. Submit the same details again to safely retry.",
      );
    } finally {
      setBusy(submit, false, "");
    }
  });

  const returning =
    new URL(location.href).searchParams.get("paymentReturn") === "1";
  if (returning) {
    const permitRef = sessionStorage.getItem("nairobi.pendingPermitRef");
    history.replaceState(null, "", "/");
    if (!permitRef || !/^NCC-LP-2026-[0-9]{6}$/u.test(permitRef)) {
      showError(
        "The checkout returned without a permit reference. Refresh your dashboard to confirm payment.",
      );
    } else {
      try {
        const answer = await confirmFeePayment({ body: { permitRef } });
        const state = field(answer.data, "state");
        if (!answer.ok || typeof state !== "string")
          throw new Error("confirmation");
        if (state === "issued") {
          sessionStorage.removeItem("nairobi.pendingPermitRef");
          showStatus(
            `Payment confirmed. ${String(field(answer.data, "permitRef"))} is now issued.`,
          );
        } else if (state === "failed") {
          showStatus(
            "Payment was not completed. Your permit is still unpaid and you can retry payment.",
          );
        } else {
          showStatus(
            "Payment confirmation is pending. Refresh this dashboard before trying again.",
          );
        }
      } catch {
        showError(
          "We could not confirm the provider result. Refresh to retry the server-side check.",
        );
      }
    }
  }
  await refreshDashboard();
}

function detail(label: string, value: string): HTMLElement {
  const row = document.createElement("div");
  const term = document.createElement("dt");
  term.textContent = label;
  const description = document.createElement("dd");
  description.textContent = value;
  row.append(term, description);
  return row;
}

function detailList(label: string, value: string): HTMLElement {
  const paragraph = document.createElement("p");
  const strong = document.createElement("strong");
  strong.textContent = `${label}: `;
  paragraph.append(strong, value);
  return paragraph;
}

async function reviewer() {
  await sessionKind("reviewer");
  element("actor").textContent = "Sub-county officer desk";
  element("reviewer").hidden = false;
  const list = element("review-list");
  const detailPanel = element("inspection-panel");
  let refreshing = false;

  function openInspection(task: ReviewTask, display: unknown) {
    detailPanel.replaceChildren();
    const heading = document.createElement("h2");
    heading.textContent = "Premises inspection";
    const restricted = document.createElement("p");
    restricted.className = "restricted-badge";
    restricted.textContent = "Staff restricted";
    const context = document.createElement("dl");
    context.className = "summary-grid";
    context.append(
      detail(
        "Application",
        String(field(display, "applicationRef") ?? "Pending reference"),
      ),
      detail("Business", String(field(display, "businessName") ?? "")),
      detail(
        "KRA PIN",
        String(field(display, "kraPin") ?? "Restricted value unavailable"),
      ),
      detail("Premises", String(field(display, "premiseAddress") ?? "")),
      detail(
        "Sub-county",
        displayOffice(String(field(display, "office") ?? "")),
      ),
      detail(
        "Licence category",
        displayCategory(String(field(display, "category") ?? "")),
      ),
      detail(
        "Fire clearance",
        String(field(display, "fireClearanceRef") ?? ""),
      ),
      detail(
        "Public health clearance",
        String(field(display, "healthClearanceRef") ?? ""),
      ),
    );
    const checklist = document.createElement("fieldset");
    const legend = document.createElement("legend");
    legend.textContent = "Premises inspection checklist";
    checklist.append(legend);
    for (const label of [
      "Zoning verified",
      "At least 300 metres from schools",
      "Fire safety reference checked",
      "Public health reference checked",
    ]) {
      const wrapper = document.createElement("label");
      wrapper.className = "check-field";
      const input = document.createElement("input");
      input.type = "checkbox";
      input.name = "inspectionCheck";
      wrapper.append(input, label);
      checklist.append(wrapper);
    }
    const remarksLabel = document.createElement("label");
    remarksLabel.htmlFor = "inspection-remarks";
    remarksLabel.textContent = "Inspection remarks";
    const remarks = document.createElement("textarea");
    remarks.id = "inspection-remarks";
    remarks.maxLength = 500;
    remarks.required = true;
    const controls = document.createElement("div");
    controls.className = "button-row";
    const claim = document.createElement("button");
    claim.type = "button";
    claim.textContent = "Claim application";
    const approve = document.createElement("button");
    approve.type = "button";
    approve.textContent = "Approve and generate fee bill";
    approve.disabled = true;
    const reject = document.createElement("button");
    reject.type = "button";
    reject.className = "button-danger";
    reject.textContent = "Reject application";
    reject.disabled = true;
    let current = task;
    claim.addEventListener("click", async () => {
      showError("");
      setBusy(claim, true, "Claiming…");
      try {
        current = await reviews.claim(current);
        claim.textContent = "Application claimed";
        approve.disabled = false;
        reject.disabled = false;
      } catch {
        showError(
          "This application could not be claimed. Refresh the queue and try again.",
        );
        setBusy(claim, false, "");
      }
    });
    approve.addEventListener("click", async () => {
      const checked = [
        ...checklist.querySelectorAll<HTMLInputElement>("input"),
      ].every((input) => input.checked);
      const note = remarks.value.trim();
      if (!checked || !note) {
        showError(
          "Complete all four checks and enter inspection remarks before approval.",
        );
        return;
      }
      setBusy(approve, true, "Approving…");
      try {
        await reviews.decide(current, {
          type: "approve",
          outcome: "approved",
          publicReason: note,
        });
        showStatus(
          "Application approved. Fee bill generated for applicant payment.",
        );
        approve.textContent = "Fee bill generated";
        reject.disabled = true;
      } catch {
        showError(
          "The approval was refused. Refresh the application before trying again.",
        );
        setBusy(approve, false, "");
      }
    });
    reject.addEventListener("click", async () => {
      const note = remarks.value.trim();
      if (!note) {
        showError("Enter inspection remarks before rejecting an application.");
        return;
      }
      setBusy(reject, true, "Rejecting…");
      try {
        await reviews.decide(current, {
          type: "reject",
          outcome: "rejected",
          reason: note,
          publicReason: "The premises inspection requirements were not met.",
        });
        showStatus("Application rejected with the recorded reason.");
        reject.textContent = "Application rejected";
        approve.disabled = true;
      } catch {
        showError(
          "The rejection was refused. Refresh the application before trying again.",
        );
        setBusy(reject, false, "");
      }
    });
    controls.append(claim, approve, reject);
    detailPanel.append(
      heading,
      restricted,
      context,
      checklist,
      remarksLabel,
      remarks,
      controls,
    );
    detailPanel.hidden = false;
    heading.scrollIntoView({ block: "start" });
  }

  async function refresh() {
    if (refreshing) return;
    refreshing = true;
    showError("");
    try {
      const page = await reviews.inbox({ queue: "permit-applications" });
      const cards: HTMLElement[] = [];
      for (const task of page.items) {
        const answer = await reviews.context(task.taskId);
        const display =
          field(answer, "context", "projection", "display") ??
          field(answer, "context", "snapshot");
        const item = document.createElement("article");
        item.className = "queue-card";
        item.dataset.application = "";
        const heading = document.createElement("h3");
        heading.textContent = String(
          field(display, "businessName") ?? "Permit application",
        );
        const sla = document.createElement("strong");
        sla.className = "sla-badge";
        sla.textContent = "14-day statutory SLA";
        const summary = document.createElement("dl");
        summary.className = "summary-grid";
        summary.append(
          detail(
            "Application",
            String(field(display, "applicationRef") ?? "Pending reference"),
          ),
          detail("UBP reference", String(field(display, "ubpReference") ?? "")),
          detail(
            "Sub-county",
            displayOffice(String(field(display, "office") ?? "")),
          ),
          detail(
            "Category",
            displayCategory(String(field(display, "category") ?? "")),
          ),
        );
        const open = document.createElement("button");
        open.type = "button";
        open.textContent = "Open inspection";
        open.addEventListener("click", () => openInspection(task, display));
        item.append(sla, heading, summary, open);
        cards.push(item);
      }
      list.replaceChildren(...cards);
      element("review-empty").hidden = page.items.length > 0;
    } finally {
      refreshing = false;
    }
  }

  element<HTMLButtonElement>("refresh-applications").addEventListener(
    "click",
    () => {
      void refresh().catch(() =>
        showError("We could not load the review queue."),
      );
    },
  );
  await refresh();
}

async function revoker() {
  await sessionKind("revoker");
  element("actor").textContent = "Compliance desk";
  element("revoker").hidden = false;
  const form = element<HTMLFormElement>("revoke-form");
  const submit = element<HTMLButtonElement>("revoke-submit");
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    showError("");
    const data = new FormData(form);
    const permitRef = text(data.get("permitRef"), 32);
    const revocationCategory = data.get("revocationCategory");
    const revocationReason = text(data.get("revocationReason"), 500);
    if (
      !permitRef ||
      !/^NCC-LP-2026-[0-9]{6}$/u.test(permitRef) ||
      ![
        "licensing-breach",
        "public-safety",
        "non-payment",
        "court-order",
      ].includes(String(revocationCategory)) ||
      !revocationReason
    ) {
      showError("Enter a valid permit reference, category and public reason.");
      return;
    }
    setBusy(submit, true, "Checking current permit…");
    try {
      const found = await permits.call("records.permit.list", {
        query: {
          accessProfile: "permit-revoker",
          $filter: `permitReference eq '${permitRef}'`,
          $select: "permitReference,businessName,office,status",
          limit: 2,
        },
      });
      if (found.data.items.length !== 1) throw new Error("permit-not-found");
      const permitId = found.data.items[0].recordId;
      const input = {
        permitId,
        revocationCategory: String(revocationCategory) as
          "licensing-breach" | "public-safety" | "non-payment" | "court-order",
        revocationReason,
      };
      const preconditions = await permits.conditions(
        "revoke-permit",
        { permitId },
        { accessProfile: "permit-revoker" },
      );
      await permits.invoke("revoke-permit", input, {
        accessProfile: "permit-revoker",
        preconditions,
      });
      form.reset();
      showStatus(
        `Permit revoked. The public verifier now reports ${permitRef} as revoked.`,
      );
    } catch {
      showError(
        "The registry refused this revocation. Check the permit, office boundary and current status.",
      );
    } finally {
      setBusy(submit, false, "");
    }
  });
}

async function verifier() {
  await sessionKind("inspector");
  element("actor").textContent = "Inspector verifier · synthetic sign-in";
  element("verifier").hidden = false;
  const form = element<HTMLFormElement>("verify-form");
  const input = element<HTMLInputElement>("verify-reference");
  const result = element("verification-result");

  async function verify(reference: string) {
    showError("");
    result.replaceChildren();
    const answer = await verifyPermit({
      method: "GET",
      query: { ref: reference },
    });
    if (!answer.ok) throw new Error("verification");
    const verified = answer.data as VerifiedPermit;
    const verdict = document.createElement("h2");
    verdict.className = `verdict verdict-${verified.verdict.toLowerCase().replaceAll("_", "-")}`;
    verdict.textContent = verified.verdict.replaceAll("_", " ");
    result.append(verdict);
    if (verified.permit) {
      const summary = document.createElement("dl");
      summary.className = "summary-grid";
      summary.append(
        detail("Permit reference", verified.permit.permitReference),
        detail("Establishment", verified.permit.businessName),
        detail("Unified business permit", verified.permit.ubpReference),
        detail("Category", displayCategory(verified.permit.category)),
        detail("Sub-county", displayOffice(verified.permit.office)),
        detail("Current status", verified.permit.status),
      );
      if (verified.permit.validFrom && verified.permit.validUntil) {
        summary.append(
          detail(
            "Validity",
            `${verified.permit.validFrom} to ${verified.permit.validUntil}`,
          ),
        );
      }
      if (verified.permit.revocationReason) {
        summary.append(
          detail("Public revocation reason", verified.permit.revocationReason),
        );
      }
      result.append(summary);
    }
    if (verified.proof?.verified === true) {
      const proof = document.createElement("details");
      proof.className = "proof-drawer";
      proof.open = true;
      const proofHeading = document.createElement("summary");
      proofHeading.textContent = "Verified JWS signature";
      const proofData = document.createElement("dl");
      proofData.append(
        detail("Algorithm", verified.proof.algorithm),
        detail("Signing key", safeIdentifier(verified.proof.keyId)),
        detail("Signed at", verified.proof.signedAt),
        detail("Token preview", safeIdentifier(verified.proof.tokenPreview)),
      );
      const redacted = document.createElement("div");
      redacted.className = "redacted-fields";
      const redactedHeading = document.createElement("strong");
      redactedHeading.textContent = "Fields withheld from this public proof";
      const redactedList = document.createElement("ul");
      for (const fieldName of verified.proof.redactedFields) {
        const item = document.createElement("li");
        item.textContent = fieldName;
        redactedList.append(item);
      }
      redacted.append(redactedHeading, redactedList);
      proof.append(proofHeading, proofData, redacted);
      result.append(proof);
    }
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const reference = input.value.trim();
    if (!/^NCC-LP-2026-[0-9]{6}$/u.test(reference)) {
      showError("Enter a permit reference such as NCC-LP-2026-000001.");
      return;
    }
    void verify(reference).catch(() =>
      showError("We could not verify that permit reference."),
    );
  });
  const reference = new URL(location.href).searchParams.get("ref");
  if (reference && /^NCC-LP-2026-[0-9]{6}$/u.test(reference)) {
    input.value = reference;
    await verify(reference);
  }
}

async function start() {
  const pages = new Map<string, () => Promise<void>>([
    ["/", applicant],
    ["/index.html", applicant],
    ["/review.html", reviewer],
    ["/revoke.html", revoker],
    ["/verify.html", verifier],
  ]);
  const show = pages.get(location.pathname);
  if (!show) throw new Error("page-not-found");
  await show();
}

void start().catch(() => {
  showError(
    "This page could not start. Sign in through the correct portal and try again.",
  );
});

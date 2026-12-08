import type { GenericFunctionContext } from "@registrystack/client/functions";

import {
  bounded,
  callerRegister,
  hash,
  json,
  logFailure,
  objectBody,
} from "../shared/http.ts";

const offices = new Set(["westlands", "starehe", "langata"]);
const categories = new Set([
  "general-retail",
  "restaurant-hotel",
  "supermarket-off",
  "temporary-event",
]);

export async function handleSubmitPermitApplication(
  request: Request,
  ctx: GenericFunctionContext,
): Promise<Response> {
  if (request.method !== "POST")
    return json({ message: "Send a POST request." }, 405);
  if (ctx.caller.kind !== "person")
    return json({ message: "A signed-in applicant is required." }, 403);
  const body = await objectBody(request);
  const allowed = [
    "businessName",
    "kraPin",
    "contactPhone",
    "ubpReference",
    "premiseAddress",
    "office",
    "category",
    "operatingHours",
    "fireClearanceRef",
    "healthClearanceRef",
  ];
  if (!body || Object.keys(body).some((key) => !allowed.includes(key)))
    return json({ message: "Send only the application fields." }, 400);
  const input = {
    applicantId: ctx.caller.person.subject,
    businessName: bounded(body.businessName, 160),
    kraPin: bounded(body.kraPin, 32),
    contactPhone: bounded(body.contactPhone, 32),
    ubpReference: bounded(body.ubpReference, 32),
    premiseAddress: bounded(body.premiseAddress, 240),
    office: body.office,
    category: body.category,
    operatingHours: bounded(body.operatingHours, 80),
    fireClearanceRef: bounded(body.fireClearanceRef, 64),
    healthClearanceRef: bounded(body.healthClearanceRef, 64),
  };
  if (
    Object.values(input).some((value) => typeof value !== "string" || !value) ||
    !offices.has(String(input.office)) ||
    !categories.has(String(input.category))
  ) {
    return json(
      { message: "Complete every application field with a supported value." },
      400,
    );
  }
  try {
    const proposals = callerRegister(ctx).proposals;
    const started = await proposals.start(
      "apply-for-permit",
      input as Record<string, string>,
      { idempotencyKey: ctx.idempotencyKey("start-application") },
    );
    const submitted = await proposals.submit(started);
    const proposalId = String(submitted.id);
    return json(
      {
        applicationRef: `APP-${hash("application", proposalId).slice(0, 12).toUpperCase()}`,
        proposalId,
        state: submitted.state,
        status: submitted.status,
      },
      201,
    );
  } catch (error) {
    logFailure(ctx, "submit-permit-application", error);
    return json({ message: "The application could not be submitted." }, 502);
  }
}

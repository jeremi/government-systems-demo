import type { GenericFunctionContext } from "@registrystack/client/functions";
import { bounded, json, logFailure } from "../shared/http.ts";

const concept = "urn:demo:evidence:nairobi-permit:public-fields";
const fields = [
  "permitReference",
  "businessName",
  "ubpReference",
  "category",
  "office",
  "status",
  "validFrom",
  "validUntil",
  "revocationReason",
];

type VerifiedAnswer = {
  values: Record<string, unknown>;
  proof: {
    verified: true;
    alg: "ES256";
    kid: string;
    issuedAt: string;
    validUntil: string;
    digest: string;
    compact: string;
  };
};
type VerifyEvidence = (
  client: any,
  policy: any,
  selectors: any,
) => Promise<VerifiedAnswer>;

function reviewedFields(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value))
    return undefined;
  const structured = value as Record<string, unknown>;
  if (
    structured.form !== "reviewed-structured-value" ||
    structured.schema !== "urn:demo:schema:nairobi-permit:public-fields:v1" ||
    !structured.fields ||
    typeof structured.fields !== "object" ||
    Array.isArray(structured.fields)
  )
    return undefined;
  const valueFields = structured.fields as Record<string, unknown>;
  return Object.keys(valueFields).length === fields.length &&
    fields.every((field) => Object.hasOwn(valueFields, field))
    ? valueFields
    : undefined;
}

export function makeVerifyPermitHandler(verifyEvidence: VerifyEvidence) {
  return async (
    request: Request,
    ctx: GenericFunctionContext,
  ): Promise<Response> => {
    if (request.method !== "GET")
      return json({ message: "Send a GET request." }, 405);
    if (ctx.caller.kind !== "person")
      return json({ message: "An inspector session is required." }, 403);
    const permitRef = bounded(
      new URL(request.url).searchParams.get("ref"),
      64,
      /^NCC-LP-2026-[0-9]{6}$/u,
    );
    if (!permitRef)
      return json({ message: "Enter a Nairobi permit reference." }, 400);
    try {
      const answer = await verifyEvidence(
        (ctx.asCaller as Record<string, unknown>).evidence,
        {
          requirement: "urn:demo:requirement:nairobi-permit:current-record:v1",
          purpose: "record-verification",
          issuer: "urn:demo:issuer:nairobi-permit",
          provider: "urn:demo:provider:nairobi-permit",
          audience: "urn:demo:resource:nairobi-permit:evidence",
          evidenceType: "urn:demo:evidence:nairobi-permit:current-record",
          selectorProfile: "breg-8-registry-6-permit-19-by-permit-reference",
          expectedConcepts: [concept],
          structured: {
            [concept]: {
              schema: "urn:demo:schema:nairobi-permit:public-fields:v1",
              fields,
            },
          },
          maximumLifetimeSeconds: 300,
        },
        { "permit-reference": permitRef },
      );
      const permit = reviewedFields(answer.values[concept]);
      if (!permit || permit.permitReference !== permitRef)
        return json(
          {
            message: "The signed permit did not match the requested reference.",
          },
          502,
        );
      const status = permit.status;
      const verdict =
        status === "issued"
          ? "VALID_ISSUED"
          : status === "revoked"
            ? "REVOKED"
            : status === "approved-awaiting-payment"
              ? "UNPAID_NOT_ISSUED"
              : undefined;
      if (!verdict)
        return json(
          { message: "The signed permit status was not recognized." },
          502,
        );
      const publicPermit = {
        ...permit,
        validFrom: permit.validFrom || undefined,
        validUntil: permit.validUntil || undefined,
        revocationReason: permit.revocationReason || undefined,
      };
      return json({
        verdict,
        permit: publicPermit,
        proof: {
          verified: true,
          algorithm: answer.proof.alg,
          keyId: answer.proof.kid,
          signedAt: answer.proof.issuedAt,
          validUntil: answer.proof.validUntil,
          digest: answer.proof.digest,
          tokenPreview: answer.proof.compact,
          redactedFields: [
            "Applicant identity",
            "KRA PIN",
            "Phone number",
            "Premises address",
            "Fire clearance reference",
            "Public health clearance reference",
          ],
        },
      });
    } catch (error) {
      const status =
        typeof error === "object" && error !== null && "status" in error
          ? Number((error as { status: unknown }).status)
          : undefined;
      if (status === 404 || status === 422)
        return json({ verdict: "NOT_FOUND", permit: null, proof: null });
      logFailure(ctx, "verify-permit-qr", error);
      return json({ message: "The signed permit could not be verified." }, 502);
    }
  };
}

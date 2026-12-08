import type { GenericFunctionContext } from "@registrystack/client/functions";

import { json } from "../shared/catalog.ts";

const editionConcept = "urn:demo:evidence:pakistan-requirement:edition";
const referenceConcept = "urn:demo:evidence:pakistan-requirement:reference";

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
  client: unknown,
  policy: Record<string, unknown>,
  selectorValues: Record<string, string>,
) => Promise<VerifiedAnswer>;

function validReference(value: unknown): value is string {
  return (
    typeof value === "string" && /^PRR-(?:ICT|PB)-RLCO-[0-9]{3}$/u.test(value)
  );
}

function upstreamStatus(error: unknown): number | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const value = error as {
    status?: unknown;
    response?: { status?: unknown };
    problem?: { status?: unknown };
  };
  for (const status of [
    value.status,
    value.response?.status,
    value.problem?.status,
  ]) {
    if (typeof status === "number") return status;
  }
  return undefined;
}

export function makeVerifyRequirementEditionHandler(
  verifyEvidence: VerifyEvidence,
) {
  return async (
    request: Request,
    ctx: GenericFunctionContext,
  ): Promise<Response> => {
    if (request.method !== "POST")
      return json({ message: "Send a POST request." }, 405);
    if (ctx.caller.kind !== "person")
      return json({ message: "A person session is required." }, 403);
    let submitted: { reference?: unknown };
    try {
      submitted = (await request.json()) as { reference?: unknown };
    } catch {
      return json({ message: "Send the requirement reference as JSON." }, 400);
    }
    if (!validReference(submitted.reference)) {
      return json(
        { message: "Enter a published PRR requirement reference." },
        400,
      );
    }
    const requirements = ctx.asCaller.requirements as {
      call(
        operation: string,
        options: Record<string, unknown>,
      ): Promise<{ data: unknown }>;
    };
    let answer: { data: unknown };
    try {
      const lookedUp = await requirements.call("records.requirement.lookup", {
        query: { accessProfile: "partner-reader" },
        body: {
          selector: "by-reference",
          values: { reference: submitted.reference },
        },
      });
      answer = lookedUp;
    } catch (error) {
      if (upstreamStatus(error) === 403 || upstreamStatus(error) === 404) {
        return json({ message: "No published requirement was found." }, 404);
      }
      return json(
        { message: "The published requirement could not be read." },
        502,
      );
    }
    const row = answer.data as {
      data?: { domainData?: { reference?: unknown; edition?: unknown } };
    };
    const requirement = row.data?.domainData;
    if (
      requirement?.reference !== submitted.reference ||
      !Number.isSafeInteger(requirement.edition)
    ) {
      return json({ message: "No published requirement was found." }, 404);
    }
    try {
      const evidence = await verifyEvidence(
        ctx.asCaller.evidence,
        {
          requirement:
            "urn:demo:requirement:pakistan-requirement:current-record:v1",
          purpose: "record-verification",
          issuer: "urn:demo:issuer:pakistan-requirement",
          provider: "urn:demo:provider:pakistan-requirement",
          audience: "urn:demo:resource:pakistan-requirement:evidence",
          evidenceType: "urn:demo:evidence:pakistan-requirement:current-record",
          selectorProfile: "breg-8-registry-11-requirement-12-by-reference",
          expectedConcepts: [referenceConcept, editionConcept],
          maximumLifetimeSeconds: 300,
        },
        { reference: submitted.reference },
      );
      if (
        evidence.values[referenceConcept] !== requirement.reference ||
        evidence.values[editionConcept] !== requirement.edition
      ) {
        return json(
          {
            message:
              "The signed edition did not match the published requirement.",
          },
          502,
        );
      }
      return json({
        reference: requirement.reference,
        edition: requirement.edition,
        proof: evidence.proof,
      });
    } catch {
      return json(
        { message: "The signed edition could not be verified." },
        502,
      );
    }
  };
}

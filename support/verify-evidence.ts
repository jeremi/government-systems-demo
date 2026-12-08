import { createHash, randomBytes } from "node:crypto";
import type {
  Client,
  Schema_FlattenedJws,
} from "@registrystack/client/products/evidence";
import { FunctionProblem } from "@registrystack/client/functions";

export interface ProofPolicy {
  requirement: string;
  purpose: string;
  issuer: string;
  provider: string;
  audience: string;
  evidenceType: string;
  selectorProfile: string;
  expectedConcepts: string[];
  structured?: Record<string, { schema: string; fields: string[] }>;
  maximumLifetimeSeconds?: number;
}

type SelectorValues = Record<string, string | number | boolean>;

function refused(): never {
  throw new FunctionProblem(
    502,
    "demo.evidence-verification",
    "Evidence assertion failed verification",
    {
      outcomeUnknown: false,
    },
  );
}

function decode(segment: string): Record<string, unknown> {
  if (!/^[A-Za-z0-9_-]+$/.test(segment) || segment.length > 350_000) refused();
  try {
    const value = JSON.parse(
      Buffer.from(segment, "base64url").toString("utf8"),
    );
    if (value === null || typeof value !== "object" || Array.isArray(value))
      refused();
    return value;
  } catch {
    refused();
  }
}

function isJws(value: unknown): value is Schema_FlattenedJws {
  return (
    !!value &&
    typeof value === "object" &&
    "protected" in value &&
    typeof value.protected === "string" &&
    "payload" in value &&
    typeof value.payload === "string" &&
    "signature" in value &&
    typeof value.signature === "string"
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function reviewedStructure(
  value: unknown,
  review: { schema: string; fields: string[] } | undefined,
) {
  return (
    !!review &&
    isRecord(value) &&
    value.form === "reviewed-structured-value" &&
    value.schema === review.schema &&
    isRecord(value.fields) &&
    Object.keys(value).length === 3 &&
    Object.keys(value.fields).length > 0 &&
    Object.entries(value.fields).every(
      ([field, item]) =>
        review.fields.includes(field) &&
        (typeof item === "string" ||
          typeof item === "boolean" ||
          Number.isSafeInteger(item)),
    )
  );
}

/**
 * Verify a local Evidence response against the service's authored policy.
 * In this preview the configured, run-managed Evidence connection is the trust
 * source. Capture its public key and definition before asking it to sign.
 */
export async function requestVerifiedEvidence(
  client: Pick<Client, "call">,
  policy: ProofPolicy,
  selectorValues: SelectorValues,
) {
  const [{ data: jwks }, { data: metadata }] = await Promise.all([
    client.call("getEvidenceJwks"),
    client.call("listEvidenceDefinitions"),
  ]);
  const definitions = metadata.definitions.filter(
    (definition) =>
      definition.requirement === policy.requirement &&
      definition.purpose === policy.purpose &&
      definition.evidenceType === policy.evidenceType,
  );
  const definition = definitions[0];
  if (
    !jwks ||
    definitions.length !== 1 ||
    !definition.responseFormats.includes("signed-jws") ||
    definition.subjects.length !== 1 ||
    definition.subjects[0].role !== "subject" ||
    definition.subjects[0].selector.profile !== policy.selectorProfile ||
    !/^sha256:[a-f0-9]{64}$/.test(definition.configurationRevision)
  )
    refused();
  const concepts = new Map(
    definition.concepts.map((concept) => [concept.concept, concept]),
  );
  if (
    concepts.size !== definition.concepts.length ||
    concepts.size !== policy.expectedConcepts.length ||
    !policy.expectedConcepts.every((concept) => concepts.has(concept))
  )
    refused();

  const nonce = randomBytes(32).toString("base64url");
  const { data: response } = await client.call("createEvidence", {
    accept: "application/jose+json",
    body: {
      requirement: policy.requirement,
      purpose: policy.purpose,
      expectedConfigurationRevision: definition.configurationRevision,
      requestNonce: nonce,
      subjects: [
        {
          role: "subject",
          selector: { profile: policy.selectorProfile, values: selectorValues },
        },
      ],
    },
  });
  if (!isJws(response) || !/^[A-Za-z0-9_-]{86}$/.test(response.signature))
    refused();
  const header = decode(response.protected);
  if (
    header.alg !== "ES256" ||
    typeof header.kid !== "string" ||
    header.typ !== "evidence+jws" ||
    header.cty !== "application/evidence+json" ||
    Object.keys(header).length !== 4
  )
    refused();
  const keys = jwks.keys.filter(
    (key) =>
      key.kid === header.kid &&
      key.alg === "ES256" &&
      key.kty === "EC" &&
      key.crv === "P-256",
  );
  if (keys.length !== 1 || response.payload.length > 350_000) refused();
  const { kty, crv, x, y } = keys[0];
  const signingInput = `${response.protected}.${response.payload}`;
  try {
    const key = await crypto.subtle.importKey(
      "jwk",
      { kty, crv, x, y },
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["verify"],
    );
    if (
      !(await crypto.subtle.verify(
        { name: "ECDSA", hash: "SHA-256" },
        key,
        Buffer.from(response.signature, "base64url"),
        Buffer.from(signingInput),
      ))
    )
      refused();
  } catch {
    refused();
  }

  const assertion = decode(response.payload);
  const expected = {
    schema: "registry.assertion-evidence/v1",
    type: "Evidence",
    assuranceProfile: "local",
    subjectBinding: "audience-scoped",
    channel: "source",
    supportsRequirement: policy.requirement,
    isConformantTo: policy.evidenceType,
    issuedBy: policy.issuer,
    providedBy: policy.provider,
    purpose: policy.purpose,
    audience: policy.audience,
    requestNonce: nonce,
    configurationRevision: definition.configurationRevision,
  };
  if (
    Object.entries(expected).some(([name, value]) => assertion[name] !== value)
  )
    refused();
  const { issuedAt, observedAt, validUntil, subjects, supportedValues } =
    assertion;
  if (
    typeof issuedAt !== "string" ||
    typeof observedAt !== "string" ||
    typeof validUntil !== "string" ||
    !Array.isArray(subjects) ||
    subjects.length !== 1 ||
    subjects[0]?.role !== "subject" ||
    !/^urn:evidence:subject:v[1-9][0-9]*_[A-Za-z0-9_-]{43}$/.test(
      subjects[0]?.binding,
    ) ||
    !Array.isArray(supportedValues)
  )
    refused();
  const issued = Date.parse(issuedAt);
  const observed = Date.parse(observedAt);
  const expires = Date.parse(validUntil);
  const now = Date.now();
  if (
    ![issued, observed, expires].every(Number.isFinite) ||
    observed > issued ||
    issued > now + 5_000 ||
    expires <= now ||
    expires <= issued ||
    expires - issued > (policy.maximumLifetimeSeconds ?? 300) * 1_000
  )
    refused();

  const values = new Map<string, unknown>();
  for (const item of supportedValues) {
    const concept = concepts.get(item?.providesValueFor);
    if (!concept || values.has(concept.concept)) refused();
    const form = concept.form.type;
    if (
      !(form === "string" && typeof item.value === "string") &&
      !(form === "integer" && Number.isSafeInteger(item.value)) &&
      !(form === "boolean" && typeof item.value === "boolean") &&
      !(
        form === "structured" &&
        reviewedStructure(item.value, policy.structured?.[concept.concept])
      )
    )
      refused();
    values.set(concept.concept, item.value);
  }
  for (const concept of concepts.values()) {
    if (concept.required && !values.has(concept.concept)) refused();
  }
  const compact = `${signingInput}.${response.signature}`;
  return {
    values: Object.fromEntries(values) as Record<string, unknown>,
    proof: {
      verified: true as const,
      alg: "ES256" as const,
      kid: header.kid,
      issuedAt,
      validUntil,
      digest: "sha256:" + createHash("sha256").update(compact).digest("hex"),
      compact: compact.slice(0, 50) + "…" + response.signature.slice(-18),
    },
  };
}

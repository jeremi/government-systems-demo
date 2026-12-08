import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import test from "node:test";
import type {
  Client,
  Schema_EvidenceRequest,
} from "@registrystack/client/products/evidence";
import { requestVerifiedEvidence } from "../../support/verify-evidence.ts";

const policy = {
  requirement: "urn:example:requirement:standing",
  purpose: "record-verification",
  issuer: "urn:example:issuer:registry",
  provider: "urn:example:provider:registry",
  audience: "urn:example:audience:inspector",
  evidenceType: "urn:example:evidence:standing",
  selectorProfile: "reference",
  expectedConcepts: ["urn:example:concept:standing"],
};
const revision = "sha256:" + "1".repeat(64);

const structured = {
  form: "reviewed-structured-value",
  schema: "urn:example:schema:standing",
  fields: { reference: "PERMIT-01", status: "issued" },
};

function setup(
  fault?: "signature" | "nonce" | "expiry" | "audience" | "disclosure",
  output: string | Record<string, unknown> = "issued",
) {
  const { privateKey, publicKey } = generateKeyPairSync("ec", {
    namedCurve: "P-256",
  });
  const key = {
    ...publicKey.export({ format: "jwk" }),
    kid: "fixture",
    alg: "ES256",
  };
  const now = new Date();
  let keyRead = false;
  const encode = (value: unknown) =>
    Buffer.from(JSON.stringify(value)).toString("base64url");
  return {
    async call(operation: string, input?: { body: Schema_EvidenceRequest }) {
      if (operation === "getEvidenceJwks") {
        keyRead = true;
        return { data: { keys: [key] } };
      }
      if (operation === "listEvidenceDefinitions") {
        return {
          data: {
            definitions: [
              {
                requirement: policy.requirement,
                purpose: policy.purpose,
                evidenceType: policy.evidenceType,
                configurationRevision: revision,
                responseFormats: ["signed-jws"],
                subjects: [
                  {
                    role: "subject",
                    selector: { profile: policy.selectorProfile },
                  },
                ],
                concepts: [
                  {
                    concept: policy.expectedConcepts[0],
                    required: true,
                    form: {
                      type:
                        typeof output === "string" ? "string" : "structured",
                    },
                  },
                ],
              },
            ],
          },
        };
      }
      assert.equal(operation, "createEvidence");
      assert.ok(keyRead);
      assert.ok(input);
      assert.equal(input.body.expectedConfigurationRevision, revision);
      assert.match(input.body.requestNonce, /^[a-z0-9_-]{43}$/i);
      const protectedHeader = encode({
        alg: "ES256",
        kid: "fixture",
        typ: "evidence+jws",
        cty: "application/evidence+json",
      });
      const payload = encode({
        schema: "registry.assertion-evidence/v1",
        type: "Evidence",
        assuranceProfile: "local",
        subjectBinding: "audience-scoped",
        channel: "source",
        supportsRequirement: policy.requirement,
        isConformantTo: policy.evidenceType,
        configurationRevision: revision,
        purpose: policy.purpose,
        issuedBy: policy.issuer,
        providedBy: policy.provider,
        audience:
          fault === "audience" ? "urn:example:audience:other" : policy.audience,
        requestNonce: fault === "nonce" ? "bad" : input.body.requestNonce,
        issuedAt: now.toISOString(),
        observedAt: now.toISOString(),
        validUntil: new Date(
          now.getTime() + (fault === "expiry" ? -1 : 300_000),
        ).toISOString(),
        subjects: [
          {
            role: "subject",
            binding: "urn:evidence:subject:v1_" + "B".repeat(43),
          },
        ],
        supportedValues: [
          { providesValueFor: policy.expectedConcepts[0], value: output },
          ...(fault === "disclosure"
            ? [
                {
                  providesValueFor: "urn:example:concept:private",
                  value: "withheld",
                },
              ]
            : []),
        ],
      });
      const signature =
        fault === "signature"
          ? Buffer.alloc(64)
          : sign("sha256", Buffer.from(`${protectedHeader}.${payload}`), {
              key: privateKey,
              dsaEncoding: "ieee-p1363",
            });
      return {
        data: {
          protected: protectedHeader,
          payload,
          signature: signature.toString("base64url"),
        },
      };
    },
  } as Pick<Client, "call">;
}

test("accepts only the reviewed structured schema and fields", async () => {
  const strictPolicy = {
    ...policy,
    structured: {
      [policy.expectedConcepts[0]]: {
        schema: structured.schema,
        fields: ["reference", "status"],
      },
    },
  };
  const result = await requestVerifiedEvidence(
    setup(undefined, structured),
    strictPolicy,
    { reference: "PERMIT-01" },
  );
  assert.deepEqual(result.values[policy.expectedConcepts[0]], structured);
  const extraField = {
    ...structured,
    fields: { ...structured.fields, contactPhone: "synthetic-private" },
  };
  await assert.rejects(
    requestVerifiedEvidence(setup(undefined, extraField), strictPolicy, {
      reference: "PERMIT-01",
    }),
    /Evidence assertion failed verification/,
  );
});

test("verifies a fresh assertion against the selected key and exact request", async () => {
  const result = await requestVerifiedEvidence(setup(), policy, {
    reference: "PERMIT-01",
  });
  assert.equal(result.values[policy.expectedConcepts[0]], "issued");
  assert.equal(result.proof.verified, true);
  assert.match(result.proof.digest, /^sha256:[a-f0-9]{64}$/);
});

for (const fault of [
  "signature",
  "nonce",
  "expiry",
  "audience",
  "disclosure",
] as const) {
  test(`refuses an assertion with invalid ${fault}`, async () => {
    await assert.rejects(
      requestVerifiedEvidence(setup(fault), policy, { reference: "PERMIT-01" }),
      /Evidence assertion failed verification/,
    );
  });
}

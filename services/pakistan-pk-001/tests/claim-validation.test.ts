import assert from "node:assert/strict";
import test from "node:test";
import { RegistryError } from "@registrystack/client/core";
import {
  expectRetrySafe,
  fakeContext,
} from "@registrystack/client/functions/testing";

import { handleClaimValidation } from "../functions/claim-validation/handler.ts";

const taskId = "00000000-0000-4000-8000-000000000001";
const task = {
  taskId,
  revision: 1,
  stageId: "aktu-validation",
  heldByCaller: false,
};
const request = () =>
  new Request("http://service.test/api/functions/claim-validation", {
    method: "POST",
    body: JSON.stringify({ taskId }),
  });

function setup({
  failedCheck,
  status,
  stageId = task.stageId,
}: {
  failedCheck?: string;
  status?: number;
  stageId?: string;
} = {}) {
  let claims = 0;
  let state = { ...task, stageId };
  const context = fakeContext("claim-validation", {
    asCaller: {
      casework: {
        async call(operation: unknown, options: unknown) {
          const query = (options as { query: Record<string, unknown> }).query;
          assert.equal(query.accessProfile, undefined);
          if (operation === "getReviewTask") return { data: state };
          assert.equal(operation, "claimReviewTask");
          claims += 1;
          if (status)
            throw new RegistryError({
              kind: "refused",
              reason: "status",
              outcomeUnknown: false,
              status,
              problem: { code: "operation.not-authorized", failedCheck },
            });
          state = { ...state, heldByCaller: true };
          return { data: state };
        },
      },
    },
  });
  return { context, claims: () => claims };
}

test("validation returns 409 only for Casework's separation-of-duties refusal", async () => {
  const { context } = setup({
    status: 403,
    failedCheck: "separation-of-duties",
  });
  const response = await handleClaimValidation(request(), context);
  assert.equal(response.status, 409);
  assert.equal((await response.json()).code, "review.separation-of-duties");
  await expectRetrySafe(handleClaimValidation, request(), context);
});

test("unrelated or generic authority refusals remain 403", async () => {
  for (const failedCheck of ["operation", undefined]) {
    const { context } = setup({ status: 403, failedCheck });
    const response = await handleClaimValidation(request(), context);
    assert.equal(response.status, 403);
    assert.notEqual(
      (await response.json()).code,
      "review.separation-of-duties",
    );
  }
});

test("the validator can retry a successful claim without a second write", async () => {
  const { context, claims } = setup();
  await expectRetrySafe(handleClaimValidation, request(), context);
  assert.equal(claims(), 1);
});

test("a technical-review task does not go through the validation claim", async () => {
  const { context, claims } = setup({ stageId: "technical-review" });
  assert.equal((await handleClaimValidation(request(), context)).status, 404);
  assert.equal(claims(), 0);
});

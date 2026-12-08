import { defineFunction } from "../../generated/server.js";

import { requestVerifiedEvidence } from "../shared/verify-evidence.ts";
import { makeVerifyRequirementEditionHandler } from "./handler.ts";

export default defineFunction(
  "verify-requirement-edition",
  makeVerifyRequirementEditionHandler(
    requestVerifiedEvidence as never,
  ) as never,
);

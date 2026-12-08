import { defineFunction } from "../../generated/server.js";

import { handleClaimValidation } from "./handler.ts";

export default defineFunction(
  "claim-validation",
  handleClaimValidation as never,
);

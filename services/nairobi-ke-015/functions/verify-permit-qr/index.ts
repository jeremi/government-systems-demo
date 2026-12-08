import { defineFunction } from "../../generated/server.js";
import { requestVerifiedEvidence } from "../shared/verify-evidence.ts";
import { makeVerifyPermitHandler } from "./handler.ts";
export default defineFunction(
  "verify-permit-qr",
  makeVerifyPermitHandler(requestVerifiedEvidence) as never,
);

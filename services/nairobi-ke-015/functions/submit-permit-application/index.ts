import { defineFunction } from "../../generated/server.js";
import { handleSubmitPermitApplication } from "./handler.ts";
export default defineFunction(
  "submit-permit-application",
  handleSubmitPermitApplication as never,
);

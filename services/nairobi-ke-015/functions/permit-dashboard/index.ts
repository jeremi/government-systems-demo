import { defineFunction } from "../../generated/server.js";
import { handlePermitDashboard } from "./handler.ts";
export default defineFunction(
  "permit-dashboard",
  handlePermitDashboard as never,
);

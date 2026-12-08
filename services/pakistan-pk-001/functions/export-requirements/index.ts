import { defineFunction } from "../../generated/server.js";

import { handleExportRequirements } from "./handler.ts";

export default defineFunction(
  "export-requirements",
  handleExportRequirements as never,
);

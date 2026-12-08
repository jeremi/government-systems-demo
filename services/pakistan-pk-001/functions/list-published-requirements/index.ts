import { defineFunction } from "../../generated/server.js";

import { handleListPublishedRequirements } from "./handler.ts";

export default defineFunction(
  "list-published-requirements",
  handleListPublishedRequirements as never,
);

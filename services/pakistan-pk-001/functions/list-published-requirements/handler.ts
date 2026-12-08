import type { GenericFunctionContext } from "@registrystack/client/functions";

import {
  filterRequirements,
  json,
  listCallerRequirements,
} from "../shared/catalog.ts";

export async function handleListPublishedRequirements(
  request: Request,
  ctx: GenericFunctionContext,
): Promise<Response> {
  if (request.method !== "GET")
    return json({ message: "Send a GET request." }, 405);
  if (ctx.caller.kind !== "person")
    return json({ message: "A person session is required." }, 403);
  try {
    const items = filterRequirements(
      await listCallerRequirements(ctx),
      new URL(request.url),
    );
    return json({ count: items.length, items });
  } catch {
    return json({ message: "The published catalog is unavailable." }, 502);
  }
}

import { RegistryError } from "@registrystack/client/core";
import type { GenericFunctionContext } from "@registrystack/client/functions";
import type { Client } from "@registrystack/client/products/casework";
import { caseworkCommands } from "@registrystack/client/tasks";

import { json } from "../shared/catalog.ts";

export async function handleClaimValidation(
  request: Request,
  ctx: GenericFunctionContext,
): Promise<Response> {
  if (request.method !== "POST")
    return json({ message: "Send a POST request." }, 405);
  if (ctx.caller.kind !== "person")
    return json({ message: "A staff session is required." }, 403);
  let taskId: unknown;
  try {
    taskId = (await request.json())?.taskId;
  } catch {
    return json({ message: "Send the validation task as JSON." }, 400);
  }
  if (
    typeof taskId !== "string" ||
    !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(taskId)
  ) {
    return json({ message: "A validation task is required." }, 400);
  }

  const casework = ctx.asCaller.casework as unknown as Client;
  const reviews = caseworkCommands(casework);
  try {
    const task = await reviews.get(taskId, { signal: ctx.signal });
    if (task.stageId !== "aktu-validation") {
      return json({ message: "The validation task is unavailable." }, 404);
    }
    if (task.heldByCaller) return json(task);
    const claimed = await Promise.race([
      reviews.claim(task, { signal: ctx.signal }),
      new Promise<never>((_, reject) =>
        setTimeout(
          () => reject(new Error("Casework claim response timed out.")),
          2500,
        ),
      ),
    ]);
    return json(claimed);
  } catch (error) {
    if (error instanceof RegistryError) {
      if (
        error.status === 403 &&
        error.problem?.failedCheck === "separation-of-duties"
      ) {
        return Response.json(
          {
            code: "review.separation-of-duties",
            title: "Separation of duties",
            status: 409,
            detail:
              "The technical reviewer cannot validate the same amendment.",
          },
          {
            status: 409,
            headers: {
              "Content-Type": "application/problem+json",
              "Cache-Control": "no-store",
            },
          },
        );
      }
      if (error.status === 403 || error.status === 404) {
        return json(
          { message: "You cannot claim this validation task." },
          error.status,
        );
      }
      if (error.status === 409 || error.status === 412) {
        return json(
          { message: "The task changed. Refresh the inbox and try again." },
          error.status,
        );
      }
    }
    try {
      const holdings = await reviews.holdings({
        queue: "requirement-reviews",
        signal: ctx.signal,
      });
      const task = holdings.items.find((item) => item.taskId === taskId);
      if (task?.stageId === "aktu-validation") {
        return json(task);
      }
    } catch {
      ctx.log.warn("Casework validation claim recovery failed.");
    }
    ctx.log.error("Casework validation claim failed.");
    return json({ message: "The validation task could not be claimed." }, 502);
  }
}

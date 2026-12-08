import { createHash } from "node:crypto";

import type { GenericFunctionContext } from "@registrystack/client/functions";

export type RecordRow = {
  id: string;
  revision: string;
  data: Record<string, unknown>;
};
export type RegisterClient = {
  list(
    type: string,
    options?: Record<string, unknown>,
  ): Promise<{ items: RecordRow[]; nextCursor?: string | null }>;
  proposals: {
    start(
      action: string,
      input: Record<string, unknown>,
      options?: Record<string, unknown>,
    ): Promise<Record<string, unknown>>;
    submit(proposal: Record<string, unknown>): Promise<Record<string, unknown>>;
    list(filter?: Record<string, unknown>): Promise<{
      items: Array<Record<string, unknown>>;
      nextCursor?: string | null;
    }>;
  };
  targetConditions(
    action: string,
    input: Record<string, unknown>,
    options?: Record<string, unknown>,
  ): Promise<unknown>;
  invoke(
    action: string,
    input: Record<string, unknown>,
    options: Record<string, unknown>,
  ): Promise<unknown>;
};

export function json(body: unknown, status = 200): Response {
  return Response.json(body, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
    },
  });
}

export async function objectBody(
  request: Request,
): Promise<Record<string, unknown> | undefined> {
  try {
    const value = await request.json();
    return value !== null && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}

export function bounded(
  value: unknown,
  maximum: number,
  pattern?: RegExp,
): string | undefined {
  if (typeof value !== "string") return undefined;
  const text = value.trim();
  return text && text.length <= maximum && (!pattern || pattern.test(text))
    ? text
    : undefined;
}

export function hash(label: string, ...parts: unknown[]): string {
  return createHash("sha256")
    .update([label, ...parts.map(String)].join("\0"))
    .digest("hex");
}

export function logFailure(
  ctx: GenericFunctionContext,
  operation: string,
  error: unknown,
): void {
  const status =
    typeof error === "object" && error !== null && "status" in error
      ? Number((error as { status: unknown }).status)
      : undefined;
  const code =
    error instanceof FunctionStageError
      ? error.stage
      : Number.isInteger(status) && status! >= 400 && status! <= 599
        ? `upstream-http-${status}`
        : error instanceof TypeError
          ? "type-error"
          : "unexpected-error";
  ctx.log.error(`${operation} failed at ${code}.`);
}

export type FunctionStage =
  | "bill-currency"
  | "payment-connection"
  | "pending-attempt"
  | "attempt-bound"
  | "provider-request"
  | "provider-correlation"
  | "payment-correlation"
  | "payment-result";

export class FunctionStageError extends Error {
  readonly stage: FunctionStage;

  constructor(stage: FunctionStage) {
    super("The operation failed at a reviewed stage.");
    this.name = "FunctionStageError";
    this.stage = stage;
  }
}

export function callerRegister(ctx: GenericFunctionContext): RegisterClient {
  return (ctx.asCaller as Record<string, unknown>).permits as RegisterClient;
}

export function serviceRegister(ctx: GenericFunctionContext): RegisterClient {
  return (ctx.asService as Record<string, unknown>).permits as RegisterClient;
}

export async function ownedPermitAndBill(
  ctx: GenericFunctionContext,
  permitRef: string,
) {
  const client = callerRegister(ctx);
  const permitPage = await client.list("permit", {
    accessProfile: "permit-applicant",
    where: { permitReference: permitRef },
    limit: 2,
  });
  if (permitPage.items.length !== 1) return undefined;
  const permit = permitPage.items[0];
  const billPage = await client.list("fee-bill", {
    accessProfile: "permit-applicant",
    limit: 100,
  });
  if (billPage.nextCursor)
    throw new Error("Applicant bill page bound exceeded.");
  const bills = billPage.items.filter((row) => row.data.permitId === permit.id);
  if (bills.length !== 1) return undefined;
  return { permit, bill: bills[0] };
}

export function paymentConnection(ctx: GenericFunctionContext) {
  const connection = ctx.connections["payment-gateway"] as
    { host?: unknown; port?: unknown } | undefined;
  const token = ctx.secrets["payment-gateway-token"];
  if (
    connection?.host !== "127.0.0.1" ||
    connection.port !== 8008 ||
    typeof token !== "string" ||
    token.length < 1
  ) {
    throw new FunctionStageError("payment-connection");
  }
  return { origin: "http://127.0.0.1:8008", token };
}

export function paymentHeaders(
  token: string,
  correlation: string,
  extra?: Record<string, string>,
) {
  return {
    Authorization: `Bearer ${token}`,
    "X-Platform-TenantId": "nairobi-county",
    "X-billerId": "NCCG-LIQUORPAY",
    "X-CorrelationID": correlation,
    ...extra,
  };
}

export function exactMajor(minor: number, scale: number): string {
  if (
    !Number.isSafeInteger(minor) ||
    minor <= 0 ||
    !Number.isInteger(scale) ||
    scale < 0 ||
    scale > 6
  )
    throw new TypeError("Invalid minor-unit amount.");
  const digits = String(minor).padStart(scale + 1, "0");
  if (!scale) return digits;
  return `${digits.slice(0, -scale)}.${digits.slice(-scale)}`;
}

export function amountLexemeMatches(
  source: unknown,
  minor: number,
  scale: number,
): boolean {
  if (
    typeof source !== "string" ||
    !Number.isSafeInteger(minor) ||
    minor <= 0 ||
    !Number.isInteger(scale) ||
    scale < 0 ||
    scale > 6
  )
    return false;
  const matched = /^(0|[1-9][0-9]*)(?:\.([0-9]+))?$/u.exec(source);
  if (!matched) return false;
  const [, whole, fraction = ""] = matched;
  if (fraction.length > scale) return false;
  try {
    return BigInt(`${whole}${fraction.padEnd(scale, "0")}`) === BigInt(minor);
  } catch {
    return false;
  }
}

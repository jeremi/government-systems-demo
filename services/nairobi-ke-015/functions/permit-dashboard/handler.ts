import type { GenericFunctionContext } from "@registrystack/client/functions";
import { callerRegister, hash, json, logFailure } from "../shared/http.ts";

export async function handlePermitDashboard(
  request: Request,
  ctx: GenericFunctionContext,
): Promise<Response> {
  if (request.method !== "GET")
    return json({ message: "Send a GET request." }, 405);
  if (ctx.caller.kind !== "person")
    return json({ message: "A signed-in applicant is required." }, 403);
  try {
    const client = callerRegister(ctx);
    const [permits, bills, proposals] = await Promise.all([
      client.list("permit", { accessProfile: "permit-applicant", limit: 100 }),
      client.list("fee-bill", {
        accessProfile: "permit-applicant",
        limit: 100,
      }),
      client.proposals.list({
        action: "apply-for-permit",
        owner: "caller",
        limit: 100,
      }),
    ]);
    if (permits.nextCursor || bills.nextCursor || proposals.nextCursor)
      throw new Error("Dashboard page bound exceeded.");
    const billByPermit = new Map(
      bills.items.map((row) => [String(row.data.permitId), row.data]),
    );
    const items = permits.items.map((row) => {
      const p = row.data;
      const b = billByPermit.get(row.id) ?? {};
      return {
        permitRef: p.permitReference,
        billRef: b.billReference,
        businessName: p.businessName,
        ubpReference: p.ubpReference,
        office: p.office,
        category: p.category,
        status:
          p.status === "approved-awaiting-payment"
            ? "approved_awaiting_payment"
            : p.status,
        feeAmountMinor: p.feeAmountMinor,
        currency: p.currency,
        currencyScale: p.currencyScale,
        billStatus: b.billStatus,
        attemptCount: b.attemptCount ?? 0,
        paymentReceiptRef: p.paymentReceiptRef,
        validFrom: p.validFrom,
        validUntil: p.validUntil,
        revocationCategory: p.revocationCategory,
        revocationReason: p.revocationReason,
      };
    });
    const applications = proposals.items
      .filter(
        (proposal) =>
          !["applied", "cancelled"].includes(String(proposal.state)),
      )
      .map((proposal) => ({
        applicationRef: `APP-${hash("application", proposal.id).slice(0, 12).toUpperCase()}`,
        businessName:
          (proposal.input as Record<string, unknown> | undefined)
            ?.businessName ?? "Permit application",
        status: proposal.status ?? proposal.state,
      }));
    return json({ items, applications });
  } catch (error) {
    logFailure(ctx, "permit-dashboard", error);
    return json({ message: "The permit dashboard is unavailable." }, 502);
  }
}

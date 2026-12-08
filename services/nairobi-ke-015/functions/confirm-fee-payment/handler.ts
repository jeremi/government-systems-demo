import type { GenericFunctionContext } from "@registrystack/client/functions";
import {
  amountLexemeMatches,
  bounded,
  FunctionStageError,
  hash,
  json,
  logFailure,
  objectBody,
  ownedPermitAndBill,
  paymentConnection,
  paymentHeaders,
  serviceRegister,
} from "../shared/http.ts";

export function makeConfirmFeePaymentHandler(fetchPayment: typeof fetch) {
  return async (
    request: Request,
    ctx: GenericFunctionContext,
  ): Promise<Response> => {
    if (request.method !== "POST")
      return json({ message: "Send a POST request." }, 405);
    if (ctx.caller.kind !== "person")
      return json({ message: "A signed-in applicant is required." }, 403);
    const submitted = await objectBody(request);
    const permitRef = bounded(
      submitted?.permitRef,
      64,
      /^NCC-LP-2026-[0-9]{6}$/u,
    );
    if (!permitRef) return json({ message: "Send one permit reference." }, 400);
    try {
      const records = await ownedPermitAndBill(ctx, permitRef);
      if (!records) return json({ message: "No permit was found." }, 404);
      const { permit, bill } = records;
      const p = permit.data;
      const b = bill.data;
      if (b.currency !== "KES" || b.currencyScale !== 2)
        throw new FunctionStageError("bill-currency");
      if (
        p.status === "issued" ||
        p.status === "revoked" ||
        b.billStatus === "paid"
      )
        return json({
          state: p.status,
          permitRef,
          paymentReceiptRef: p.paymentReceiptRef,
        });
      const transfer = bounded(b.activeTransferRequestId, 50);
      const requestId = bounded(b.activeRequestId, 12);
      const wireBillId = bounded(b.activeWireBillId, 10);
      if (
        p.status !== "approved-awaiting-payment" ||
        b.billStatus !== "attempt-pending" ||
        !transfer ||
        !requestId ||
        !wireBillId
      )
        return json({ state: "pending", permitRef });
      const provider = paymentConnection(ctx);
      const pollId = `p${hash("poll", transfer).slice(0, 19)}`;
      const response = await fetchPayment(
        `${provider.origin}/transferRequests/${encodeURIComponent(transfer)}`,
        { signal: ctx.signal, headers: paymentHeaders(provider.token, pollId) },
      );
      if (!response.ok) throw new FunctionStageError("provider-request");
      const amountSources = new WeakMap<object, string>();
      const parseWithSource = JSON.parse as (
        text: string,
        reviver: (
          this: object,
          key: string,
          value: unknown,
          context?: { source?: string },
        ) => unknown,
      ) => unknown;
      const result = parseWithSource(
        await response.text(),
        function (key, value, context) {
          if (
            key === "amount" &&
            typeof value === "number" &&
            typeof context?.source === "string"
          )
            amountSources.set(this, context.source);
          return value;
        },
      ) as Record<string, unknown>;
      const amountSource = amountSources.get(result);
      const exactCorrelation =
        result.transferRequestId === transfer &&
        result.RequestId === requestId &&
        result.billId === wireBillId &&
        result.currency === b.currency &&
        amountLexemeMatches(
          amountSource,
          Number(b.amountMinor),
          Number(b.currencyScale),
        );
      if (!exactCorrelation)
        throw new FunctionStageError("payment-correlation");
      const pair = `${result.requestStatus}/${result.paymentStatus}`;
      if (pair === "PND/PENDING" || pair === "COM/PENDING")
        return json({ state: "pending", permitRef });
      const service = serviceRegister(ctx);
      if (pair === "RJC/FAILED" || pair === "EXP/EXPIRED") {
        const input = {
          billId: bill.id,
          transferRequestId: transfer,
          requestId,
          wireBillId,
        };
        const preconditions = await service.targetConditions(
          "record-failed-payment-attempt",
          { billId: bill.id },
        );
        await service.invoke("record-failed-payment-attempt", input, {
          preconditions,
          idempotencyKey: ctx.idempotencyKey(
            "record-failed-payment",
            bill.id,
            transfer,
          ),
        });
        return json({ state: "failed", permitRef });
      }
      const receipt = bounded(
        result.PaymentReferenceID,
        20,
        /^SIM-[A-Za-z0-9._-]+$/u,
      );
      if (
        pair !== "COM/PAID" ||
        !receipt ||
        receipt === transfer ||
        !Number.isSafeInteger(result.lastUpdateDate) ||
        Number(result.lastUpdateDate) < 0
      )
        throw new FunctionStageError("payment-result");
      const input = {
        permitId: permit.id,
        billId: bill.id,
        transferRequestId: transfer,
        requestId,
        wireBillId,
        amountMinor: b.amountMinor,
        currency: b.currency,
        currencyScale: b.currencyScale,
        paymentReceiptRef: receipt,
        paidAt: new Date(Number(result.lastUpdateDate) * 1000).toISOString(),
      };
      const preconditions = await service.targetConditions(
        "record-fee-receipt-and-issue",
        { permitId: permit.id, billId: bill.id },
      );
      await service.invoke("record-fee-receipt-and-issue", input, {
        preconditions,
        idempotencyKey: ctx.idempotencyKey(
          "issue-paid-permit",
          bill.id,
          transfer,
          receipt,
        ),
      });
      return json({ state: "issued", permitRef, paymentReceiptRef: receipt });
    } catch (error) {
      logFailure(ctx, "confirm-fee-payment", error);
      return json(
        { message: "The payment result could not be verified." },
        502,
      );
    }
  };
}

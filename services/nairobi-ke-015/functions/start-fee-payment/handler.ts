import type { GenericFunctionContext } from "@registrystack/client/functions";
import {
  bounded,
  exactMajor,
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

export function makeStartFeePaymentHandler(fetchPayment: typeof fetch) {
  return async (
    request: Request,
    ctx: GenericFunctionContext,
  ): Promise<Response> => {
    if (request.method !== "POST")
      return json({ message: "Send a POST request." }, 405);
    if (ctx.caller.kind !== "person")
      return json({ message: "A signed-in applicant is required." }, 403);
    const body = await objectBody(request);
    const permitRef = bounded(body?.permitRef, 64, /^NCC-LP-2026-[0-9]{6}$/u);
    if (
      !permitRef ||
      !body ||
      Object.keys(body).some((key) => key !== "permitRef")
    )
      return json({ message: "Send one permit reference." }, 400);
    try {
      const records = await ownedPermitAndBill(ctx, permitRef);
      if (!records)
        return json({ message: "No unpaid permit was found." }, 404);
      const { permit, bill } = records;
      const p = permit.data;
      const b = bill.data;
      if (b.currency !== "KES" || b.currencyScale !== 2)
        throw new FunctionStageError("bill-currency");
      const provider = paymentConnection(ctx);
      const amount = exactMajor(Number(b.amountMinor), Number(b.currencyScale));
      if (
        p.status === "approved-awaiting-payment" &&
        b.billStatus === "attempt-pending"
      ) {
        const activeTransfer = bounded(b.activeTransferRequestId, 50);
        if (!activeTransfer) throw new FunctionStageError("pending-attempt");
        return json({
          checkoutUrl: `${provider.origin}/pay/${encodeURIComponent(activeTransfer)}`,
          transferRequestId: activeTransfer,
          billReference: b.billReference,
          amountFormatted: `${amount} KES`,
        });
      }
      if (p.status !== "approved-awaiting-payment" || b.billStatus !== "due")
        return json(
          { message: "This permit does not have a payable bill." },
          409,
        );
      const attempt = Number(b.attemptCount) + 1;
      if (!Number.isSafeInteger(attempt) || attempt < 1 || attempt > 100)
        throw new FunctionStageError("attempt-bound");
      const seed = hash("payment-attempt", bill.id, attempt);
      const requestId = `r${seed.slice(0, 11)}`;
      const wireBillId = `b${seed.slice(11, 20)}`;
      const rtpId = Number.parseInt(seed.slice(20, 32), 16) || 1;
      const financialAddress = `p${hash("payer", ctx.caller.person.subject).slice(0, 20)}`;
      const returnUrl = new URL("/?paymentReturn=1", request.url).href;
      const payload = `{"requestId":${JSON.stringify(requestId)},"rtpId":${rtpId},"billID":${JSON.stringify(wireBillId)},"requestType":"00","payerFiDetails":{"payerFIBIC":"TESTBANK","financialAddress":${JSON.stringify(financialAddress)}},"billDetails":{"billerName":"NCCG","amount":${amount},"currency":"KES"}}`;
      const response = await fetchPayment(`${provider.origin}/rtpRequest`, {
        method: "POST",
        signal: ctx.signal,
        headers: {
          ...paymentHeaders(provider.token, requestId, {
            "Content-Type": "application/json",
            "X-Callback-URL": "https://programme.example.test/callback",
            "X-Return-URL": returnUrl,
          }),
        },
        body: payload,
      });
      if (!response.ok) throw new FunctionStageError("provider-request");
      const acknowledged = (await response.json()) as Record<string, unknown>;
      const transferRequestId = bounded(acknowledged.transferRequestId, 50);
      if (
        acknowledged.responseCode !== "00" ||
        acknowledged.requestID !== requestId ||
        acknowledged.rtpId !== rtpId ||
        !transferRequestId
      )
        throw new FunctionStageError("provider-correlation");
      const input = {
        billId: bill.id,
        nextAttemptCount: attempt,
        transferRequestId,
        requestId,
        wireBillId,
      };
      const service = serviceRegister(ctx);
      const preconditions = await service.targetConditions(
        "bind-payment-attempt",
        { billId: bill.id },
      );
      await service.invoke("bind-payment-attempt", input, {
        preconditions,
        idempotencyKey: ctx.idempotencyKey(
          "bind-payment-attempt",
          bill.id,
          attempt,
        ),
      });
      return json({
        checkoutUrl: `${provider.origin}/pay/${encodeURIComponent(transferRequestId)}`,
        transferRequestId,
        billReference: b.billReference,
        amountFormatted: `${amount} KES`,
      });
    } catch (error) {
      logFailure(ctx, "start-fee-payment", error);
      return json(
        { message: "The hosted payment could not be started safely." },
        502,
      );
    }
  };
}

import { defineFunction } from "../../generated/server.js";
import { makeConfirmFeePaymentHandler } from "./handler.ts";
export default defineFunction(
  "confirm-fee-payment",
  makeConfirmFeePaymentHandler(fetch) as never,
);

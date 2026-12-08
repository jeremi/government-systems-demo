import { defineFunction } from "../../generated/server.js";
import { makeStartFeePaymentHandler } from "./handler.ts";
export default defineFunction(
  "start-fee-payment",
  makeStartFeePaymentHandler(fetch) as never,
);

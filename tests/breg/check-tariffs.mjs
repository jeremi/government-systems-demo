import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";

const [bregctl, receipts] = process.argv.slice(2);
if (!bregctl || !receipts || ![bregctl, receipts].every(isAbsolute)) {
  throw new Error(
    "Give the absolute BReg tool path and private test receipt directory.",
  );
}
const registry = fileURLToPath(
  new URL("../../services/nairobi-ke-015/registry/", import.meta.url),
);
const applicant = "synthetic-test-subject";
const recordOwner = {
  "applicant-id": applicant,
  "payment-recorder-id": "nairobi-ke-015-functions-payment-recorder",
  "seed-authority-id": "liquorpay-demo-seeder",
  office: "westlands",
  currency: "KES",
  "currency-scale": 2,
};
const premise = {
  "kra-pin": "A000000001X",
  "contact-phone": "+254700000001",
  "business-name": "Sample civic fixture",
  "ubp-reference": "UBP-NBO-10284",
  "premise-address": "Synthetic premises, Westlands",
  "operating-hours": "10:00 to 22:00",
  "fire-clearance-ref": "FIRE-SYNTHETIC",
  "health-clearance-ref": "HEALTH-SYNTHETIC",
};
const tariffs = {
  "general-retail": 5_000_000,
  "restaurant-hotel": 3_000_000,
  "supermarket-off": 8_000_000,
  "temporary-event": 1_000_000,
};

mkdirSync(receipts, { mode: 0o700, recursive: true });
for (const [category, tariff] of Object.entries(tariffs)) {
  const input = join(receipts, `${category}.input.json`);
  const expected = join(receipts, `${category}.expected.json`);
  writeFileSync(
    input,
    JSON.stringify({
      ...premise,
      "applicant-id": applicant,
      office: "westlands",
      category,
    }),
    { mode: 0o600 },
  );
  writeFileSync(
    expected,
    JSON.stringify({
      effects: [
        {
          id: "permit",
          set: {
            ...recordOwner,
            ...premise,
            category,
            "fee-amount-minor": tariff,
            status: "approved-awaiting-payment",
          },
        },
        {
          id: "bill",
          set: {
            ...recordOwner,
            "permit-id": { fromEffect: "permit" },
            "tariff-code": category,
            "amount-minor": tariff,
            "bill-status": "due",
            "attempt-count": 0,
          },
        },
      ],
    }),
    { mode: 0o600 },
  );
  const args = [
    "project",
    "action-test",
    registry,
    "--action",
    "apply-for-permit",
    "--input",
    input,
    "--expect",
    expected,
  ];
  execFileSync(bregctl, args, { stdio: "inherit" });
  console.log(
    `Tariff ${category}: native BReg plan matched the exact permit and bill effects.`,
  );
}

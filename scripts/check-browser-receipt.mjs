import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const [check, receipt, nairobi, pakistan] = process.argv.slice(2);
const entries = readFileSync(receipt, "utf8")
  .trim()
  .split("\n")
  .map((line) => JSON.parse(line));
const origin = (file) =>
  new URL(JSON.parse(readFileSync(file, "utf8")).application).origin;
if (check === "dom") {
  for (const [file, paths] of [
    [nairobi, ["/", "/review.html", "/revoke.html", "/verify.html"]],
    [pakistan, ["/", "/editor.html", "/review.html", "/validate.html"]],
  ]) {
    const seen = new Set(
      entries
        .filter(
          (entry) => entry.kind === "dom" && entry.origin === origin(file),
        )
        .map((entry) => entry.pathname),
    );
    for (const path of paths)
      assert.ok(seen.has(path), `Missing visible-text assertion for ${path}`);
  }
  console.log(
    "Visible text checked for raw UUIDs on all eight application pages.",
  );
} else if (check === "network") {
  assert.ok(
    entries.some((entry) => entry.kind === "network-guard"),
    "Missing loopback request guard",
  );
  assert.ok(
    entries.every((entry) => entry.kind !== "external-request"),
    "Browser attempted an external request",
  );
  console.log(
    "No external runtime request during the guarded browser journeys.",
  );
} else {
  throw new Error("Choose dom or network.");
}

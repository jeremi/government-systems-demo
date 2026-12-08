import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = new URL("../../", import.meta.url);
const lock = JSON.parse(
  readFileSync(new URL("package-lock.json", root), "utf8"),
);
for (const [name, item] of Object.entries(lock.packages)) {
  if (!name) continue;
  assert.ok(
    item.integrity?.startsWith("sha512-"),
    `Missing npm integrity for ${name}`,
  );
  assert.equal(
    new URL(item.resolved).origin,
    "https://registry.npmjs.org",
    `Nonpublic npm source for ${name}`,
  );
}
const simulator = readFileSync(
  new URL("mocks/payment-simulator/uv.lock", root),
  "utf8",
);
for (const [source] of simulator.matchAll(/^source = \{ .* \}$/gm)) {
  assert.ok(
    source === 'source = { registry = "https://pypi.org/simple" }' ||
      source === 'source = { editable = "." }',
    "The Python lock must use PyPI and the vendored simulator",
  );
}
console.log(`Public dependency locks verified in ${fileURLToPath(root)}`);

import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = new URL("../", import.meta.url);
for (const name of [
  "README.md",
  "docs/architecture.md",
  "docs/rfp-scope-matrix.md",
]) {
  assert.ok(
    readFileSync(new URL(name, root), "utf8").trim().length > 500,
    `Incomplete ${name}`,
  );
}
const committed = fileURLToPath(new URL("docs/screenshots", root));
const fresh = process.argv[2];
assert.ok(
  !fresh || isAbsolute(fresh),
  "Give an absolute screenshot directory.",
);
for (const directory of new Set([committed, fresh ?? committed])) {
  const names = readdirSync(directory).filter((name) => name.endsWith(".png"));
  for (const prefix of ["nairobi", "pakistan"]) {
    assert.ok(
      names.filter((name) => name.startsWith(prefix)).length >= 4,
      `Missing ${prefix} browser captures`,
    );
  }
  for (const name of names) {
    const bytes = readFileSync(join(directory, name));
    assert.equal(
      bytes.subarray(0, 8).toString("hex"),
      "89504e470d0a1a0a",
      `Invalid PNG ${name}`,
    );
    assert.ok(
      bytes.readUInt32BE(16) >= 1920 && bytes.readUInt32BE(20) >= 1080,
      `Expected high-DPI ${name}`,
    );
  }
  console.log(
    `Three guides and ${names.length} high-DPI browser captures checked.`,
  );
}

import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { contentFindings } from "./rules.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const git = (...args) =>
  execFileSync("git", ["--no-optional-locks", "-C", root, ...args], {
    maxBuffer: 24 * 1024 * 1024,
  });
const files = git(
  "ls-files",
  "--cached",
  "--others",
  "--exclude-standard",
  "-z",
)
  .toString()
  .split("\0")
  .filter(Boolean);
const failures = [];

function scan(label, bytes, options = {}) {
  if (label.endsWith(".png")) {
    // Playwright captures contain pixel data and standard PNG metadata.
    for (let offset = 8; offset + 12 <= bytes.length;) {
      const length = bytes.readUInt32BE(offset);
      const type = bytes.toString("ascii", offset + 4, offset + 8);
      if (["tEXt", "iTXt", "zTXt", "eXIf"].includes(type)) {
        failures.push(`${label}: screenshot metadata`);
      }
      offset += length + 12;
    }
    return;
  }
  if (bytes.includes(0)) {
    failures.push(`${label}: unexpected binary file`);
    return;
  }
  for (const { line, rule } of contentFindings(
    bytes.toString("utf8"),
    options,
  )) {
    failures.push(`${label}:${line}: ${rule}`);
  }
}

function vendorTest(path) {
  return path.startsWith("mocks/payment-simulator/tests/");
}

for (const file of new Set(files)) {
  if (
    /(?:^|\/)(?:fixture|node_modules|\.env(?:[./]|$)|\.runtime)(?:\/|$)|\.(?:sqlite3?|pem|key|p12|pfx)$/i.test(
      file,
    )
  ) {
    failures.push(`${file}: runtime or secret artifact`);
    continue;
  }
  const path = join(root, file);
  if (!lstatSync(path).isFile()) {
    failures.push(`${file}: expected a regular file`);
    continue;
  }
  scan(file, readFileSync(path), { vendorTest: vendorTest(file) });
}

// Publication includes the history. Inspect each unique staged and committed blob.
const scanned = new Set();
function scanBlob(hash, file) {
  if (scanned.has(hash)) return;
  scanned.add(hash);
  scan(`Git blob ${file}`, git("cat-file", "blob", hash), {
    vendorTest: vendorTest(file),
  });
}
for (const entry of git("ls-files", "--stage", "-z")
  .toString()
  .split("\0")
  .filter(Boolean)) {
  const tab = entry.indexOf("\t");
  scanBlob(entry.slice(0, tab).split(" ")[1], entry.slice(tab + 1));
}
for (const entry of git(
  "rev-list",
  "--objects",
  "--all",
  "--filter=object:type=blob",
)
  .toString()
  .split("\n")) {
  const separator = entry.indexOf(" ");
  if (separator > 0)
    scanBlob(entry.slice(0, separator), entry.slice(separator + 1));
}
for (const [index, message] of git("log", "--all", "--format=%B", "-z")
  .toString()
  .split("\0")
  .entries()) {
  scan(`Git commit message ${index + 1}`, Buffer.from(message), {
    commit: true,
  });
}

const disclaimer = /synthetic (?:demo|demonstration)/i;
const publicPages = files.filter((name) =>
  /\/web\/public\/[^/]+\.html$/.test(name),
);
if (publicPages.length !== 8)
  failures.push("Expected eight authored HTML pages");
for (const path of ["README.md", ...publicPages]) {
  if (
    !files.includes(path) ||
    !disclaimer.test(readFileSync(join(root, path), "utf8"))
  ) {
    failures.push(`${path}: visible synthetic-demo disclaimer required`);
  }
}

if (failures.length) {
  // Report a location and a rule only. Never print a matched value.
  console.error(failures.join("\n"));
  process.exitCode = 1;
} else {
  console.log(
    `Public hygiene passed for ${files.length} files and Git history.`,
  );
}

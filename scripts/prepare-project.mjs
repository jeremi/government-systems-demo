import { randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readlinkSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const name = process.argv[2];
const projectNames = ["nairobi-ke-015", "pakistan-pk-001"];
if (!projectNames.includes(name))
  throw new Error("Choose one declared service directory.");
const project = join(root, "services", name);
const publishedModules = join(root, "node_modules");
const expectedVersion = JSON.parse(
  readFileSync(join(root, "package.json"), "utf8"),
).dependencies["@registrystack/client"];
const officialPackage = join(
  publishedModules,
  "@registrystack",
  "client",
  "package.json",
);
if (!existsSync(officialPackage)) {
  execFileSync(
    "npm",
    ["ci", "--prefix", root, "--ignore-scripts", "--no-audit", "--no-fund"],
    {
      stdio: "inherit",
    },
  );
}
if (
  JSON.parse(readFileSync(officialPackage, "utf8")).version !== expectedVersion
) {
  throw new Error(
    "The installed public client does not match the lock. Run npm ci first.",
  );
}

const link = join(project, "node_modules");
try {
  symlinkSync(publishedModules, link, "dir");
} catch (error) {
  if (error.code !== "EEXIST") throw error;
  const current = lstatSync(link);
  if (!current.isSymbolicLink() || readlinkSync(link) !== publishedModules) {
    throw new Error(
      "The service already has an independently installed node_modules directory.",
    );
  }
}

const shared = join(project, "functions", "shared");
mkdirSync(shared, { recursive: true });
copyFileSync(
  join(root, "support", "verify-evidence.ts"),
  join(shared, "verify-evidence.ts"),
);

if (name === "nairobi-ke-015") {
  const fixture = join(project, "fixture");
  mkdirSync(fixture, { mode: 0o700, recursive: true });
  const secret = join(fixture, "payment-gateway-token");
  try {
    writeFileSync(secret, randomBytes(32).toString("base64url") + "\n", {
      flag: "wx",
      mode: 0o600,
    });
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
  }
  const info = lstatSync(secret);
  if (
    !info.isFile() ||
    info.uid !== process.getuid() ||
    (info.mode & 0o777) !== 0o600
  ) {
    throw new Error(
      "The Nairobi payment fixture must be a regular owner-only file (mode 0600).",
    );
  }
}

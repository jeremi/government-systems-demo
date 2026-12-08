import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, readdir, readFile, readlink } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import assert from "node:assert/strict";

const [root, before] = process.argv.slice(2);
if (!root || !isAbsolute(root))
  throw new Error("Give the absolute rehearsal directory.");
// Running rehearsals can update their own database journals and audit logs.
// An explicit local inventory can identify such entries. A listed directory
// still contributes its path and mode to the snapshot.
const live = new Set(
  process.env.DEMO_BASELINE_LIVE
    ? JSON.parse(await readFile(process.env.DEMO_BASELINE_LIVE, "utf8"))
    : [],
);

async function snapshot(name) {
  const stamp = createHash("sha256");
  let entries = 0;
  async function walk(relative) {
    const file = join(root, relative);
    const info = await lstat(file);
    stamp.update(JSON.stringify([relative, info.mode]));
    entries++;
    if (live.has(relative)) return;
    if (info.isDirectory()) {
      for (const child of (await readdir(file)).sort())
        await walk(join(relative, child));
    } else if (info.isSymbolicLink()) {
      stamp.update(await readlink(file));
    } else if (info.isFile()) {
      stamp.update(JSON.stringify([info.size, info.mtimeMs]));
      for await (const chunk of createReadStream(file)) stamp.update(chunk);
    }
  }
  await walk(name);
  return { entries, sha256: stamp.digest("hex") };
}
const actual = Object.fromEntries(
  await Promise.all(
    ["projects", "runs"].map(async (name) => [name, await snapshot(name)]),
  ),
);
if (before) {
  assert.deepEqual(
    actual,
    JSON.parse(await readFile(before, "utf8")),
    "Protected rehearsal files changed",
  );
  console.log(
    `Protected projects and runs match the snapshot (${live.size} live state paths checked by path and mode).`,
  );
} else {
  console.log(JSON.stringify(actual, null, 2));
}

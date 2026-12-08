import { readFileSync, writeFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { parse, parseDocument } from "yaml";

const project = process.argv[2];
if (!project || !isAbsolute(project))
  throw new Error("Give an absolute service project directory.");
const sessionPath = join(project, "session.yaml");
const session = parseDocument(readFileSync(sessionPath, "utf8"));
const block = parse(
  readFileSync(
    join(project, "fixture", "generated-session-functions.yaml"),
    "utf8",
  ),
);
if (
  session.errors.length ||
  !block.functions?.serviceId ||
  !block.functions?.entries
) {
  throw new Error("The checker did not produce a valid functions block.");
}
session.set("functions", block.functions);
writeFileSync(sessionPath, session.toString());

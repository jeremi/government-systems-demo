// Project the development sign-in inventory into an offline checker fixture.
// Registry Session's development runner supplies its own ephemeral identity.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { parse, stringify } from "yaml";

const project = process.argv[2];
if (!project || !isAbsolute(project))
  throw new Error("Give the absolute authored project directory.");
const serviceBytes = readFileSync(join(project, "service.yaml"));
const devBytes = readFileSync(join(project, "dev.yaml"));
const service = parse(serviceBytes.toString());
const dev = parse(devBytes.toString());
const session = parse(readFileSync(join(project, "session.yaml"), "utf8"));
const fixture = join(project, "fixture");
mkdirSync(fixture, { recursive: true, mode: 0o700 });

function digest(bytes) {
  return {
    digest: "sha256:" + createHash("sha256").update(bytes).digest("hex"),
  };
}

const clients = {};
const serviceRoles = {};
const facts = {};
for (const { asService } of Object.values(service.functions)) {
  if (!asService) continue;
  const { role, products } = asService;
  const clientId = `${service.service.publicService}-functions-${role}`;
  clients[clientId] = {
    kind: "machine",
    sub: clientId,
    roles: [role],
    signingKeyRef: `secret:file/${role}-function-key`,
  };
  const binding = (serviceRoles[role] ??= { clientId, products: {} });
  for (const name of products) {
    if (binding.products[name]) continue;
    const registry = service.products.breg?.projects?.[name];
    if (!registry)
      throw new Error(
        `This demo's service role fixture expects a BReg project for ${name}.`,
      );
    const registryBytes = readFileSync(
      join(project, registry.path, "registry.yaml"),
    );
    const registryProject = parse(registryBytes.toString());
    const accessProfiles = service.roles[role].accessProfiles.breg;
    const scopes = [
      ...new Set(
        accessProfiles.flatMap(
          (profile) => registryProject.accessProfiles[profile].requiredScopes,
        ),
      ),
    ].sort();
    binding.products[name] = {
      kind: "breg",
      project: name,
      accessProfiles,
      audience: dev.audiences[name],
      scopes,
    };
    facts.breg = digest(registryBytes);
  }
}

const sessionApps = Object.fromEntries(
  Object.entries(session.signIns).map(([kind, signIn]) => {
    const client = signIn.productTokens?.clientId ?? signIn.clientId;
    const people = Object.entries(dev.people).filter(
      ([actor, person]) =>
        Object.hasOwn(dev.preview.actors, actor) && person.client === client,
    );
    const roles = [
      ...new Set(people.flatMap(([, person]) => person.roles)),
    ].sort();
    if (!roles.length)
      throw new Error(
        `Match sign-in ${kind} to the client of a development actor.`,
      );
    const modules = session.modules.filter((module) =>
      module.signIns?.includes(kind),
    );
    const audiences = [
      ...new Set(
        modules.map((module) =>
          module.audience === "person"
            ? session.personAudience
            : module.audience,
        ),
      ),
    ].sort();
    return [
      signIn.clientId,
      { roles, audiences, products: modules.map((module) => module.id) },
    ];
  }),
);
const receipt = {
  apiVersion: "id.registrystack.org/formats/platform/identity-receipt/v1",
  kind: "PlatformIdentityReceipt",
  issuer: "https://identity.example.test",
  thunderid: { version: "offline-fixture", image: "offline-fixture" },
  inputs: {
    deployment: digest(devBytes),
    service: digest(serviceBytes),
    facts,
    publicJwks: {},
  },
  functionBindings: { serviceRoles },
  clients,
  users: {},
  requiredEnvironment: [],
  sessionApps,
};
writeFileSync(
  join(fixture, "identity-receipt.json"),
  JSON.stringify(receipt, null, 2) + "\n",
  { mode: 0o600 },
);

// The standalone functions generator reserves /api/functions against every
// prefix. The development gateway supports an authored root page. Check the
// equivalent explicit HTML entry path for the offline deployment projection.
session.pages = session.pages.map((page) =>
  page.prefix === "/" ? { ...page, prefix: "/index.html" } : page,
);
writeFileSync(join(fixture, "session-check.yaml"), stringify(session), {
  mode: 0o600,
});

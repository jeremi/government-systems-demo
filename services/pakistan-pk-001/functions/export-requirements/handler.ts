import type { GenericFunctionContext } from "@registrystack/client/functions";

import {
  filterRequirements,
  json,
  listCallerRequirements,
  type PublishedRequirement,
} from "../shared/catalog.ts";

const columns: ReadonlyArray<[keyof PublishedRequirement, string]> = [
  ["reference", "Reference"],
  ["jurisdiction", "Jurisdiction"],
  ["instrumentType", "Instrument type"],
  ["sector", "Sector"],
  ["issuingAgency", "Issuing agency"],
  ["title", "Title"],
  ["summary", "Summary"],
  ["legalBasis", "Legal basis"],
  ["gazetteReference", "Gazette reference"],
  ["complianceFeePkr", "Compliance fee (PKR)"],
  ["statutorySlaDays", "Statutory SLA (days)"],
  ["edition", "Edition"],
  ["effectiveDate", "Effective date"],
  ["publicationStatus", "Publication status"],
  ["lastChangeReason", "Last change reason"],
];

function csvCell(value: unknown): string {
  let text = String(value ?? "");
  if (/^[=+\-@\t\r]/u.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

function csv(requirements: PublishedRequirement[]): string {
  const rows = [columns.map(([, label]) => csvCell(label)).join(",")];
  for (const requirement of requirements) {
    rows.push(columns.map(([key]) => csvCell(requirement[key])).join(","));
  }
  return `${rows.join("\r\n")}\r\n`;
}

export async function handleExportRequirements(
  request: Request,
  ctx: GenericFunctionContext,
): Promise<Response> {
  if (request.method !== "GET")
    return json({ message: "Send a GET request." }, 405);
  if (ctx.caller.kind !== "person")
    return json({ message: "A person session is required." }, 403);
  const url = new URL(request.url);
  const format = url.searchParams.get("format") ?? "csv";
  if (format !== "csv" && format !== "json") {
    return json({ message: "Choose CSV or JSON." }, 400);
  }
  try {
    const items = filterRequirements(await listCallerRequirements(ctx), url);
    if (format === "json") {
      return new Response(
        JSON.stringify(
          { exportedAt: "synthetic-demo", count: items.length, items },
          null,
          2,
        ),
        {
          status: 200,
          headers: {
            "Cache-Control": "no-store",
            "Content-Disposition":
              'attachment; filename="pakistan-regulatory-requirements.json"',
            "Content-Type": "application/json; charset=utf-8",
          },
        },
      );
    }
    return new Response(csv(items), {
      status: 200,
      headers: {
        "Cache-Control": "no-store",
        "Content-Disposition":
          'attachment; filename="pakistan-regulatory-requirements.csv"',
        "Content-Type": "text/csv; charset=utf-8",
      },
    });
  } catch {
    return json(
      { message: "The published catalog export is unavailable." },
      502,
    );
  }
}

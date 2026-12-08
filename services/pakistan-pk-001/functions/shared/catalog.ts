import type { GenericFunctionContext } from "@registrystack/client/functions";

export type InstrumentType = "licence" | "permit" | "noc" | "registration";

export type PublishedRequirement = {
  reference: string;
  jurisdiction: string;
  instrumentType: InstrumentType;
  sector: string;
  issuingAgency: string;
  title: string;
  summary: string;
  legalBasis: string;
  gazetteReference: string;
  complianceFeePkr: number;
  statutorySlaDays: number;
  edition: number;
  effectiveDate: string;
  publicationStatus: "published";
  lastChangeReason: string;
};

type RecordRow = { data?: Partial<PublishedRequirement> };
type ListPage = { items?: RecordRow[]; nextCursor?: string | null };

const instruments = new Set<InstrumentType>([
  "licence",
  "permit",
  "noc",
  "registration",
]);

function isPublishedRequirement(
  value: Partial<PublishedRequirement>,
): value is PublishedRequirement {
  return (
    typeof value.reference === "string" &&
    typeof value.jurisdiction === "string" &&
    typeof value.instrumentType === "string" &&
    instruments.has(value.instrumentType as InstrumentType) &&
    typeof value.sector === "string" &&
    typeof value.issuingAgency === "string" &&
    typeof value.title === "string" &&
    typeof value.summary === "string" &&
    typeof value.legalBasis === "string" &&
    typeof value.gazetteReference === "string" &&
    typeof value.complianceFeePkr === "number" &&
    Number.isSafeInteger(value.complianceFeePkr) &&
    typeof value.statutorySlaDays === "number" &&
    Number.isSafeInteger(value.statutorySlaDays) &&
    typeof value.edition === "number" &&
    Number.isSafeInteger(value.edition) &&
    typeof value.effectiveDate === "string" &&
    value.publicationStatus === "published" &&
    typeof value.lastChangeReason === "string"
  );
}

export function json(body: unknown, status = 200): Response {
  return Response.json(body, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
    },
  });
}

export async function listCallerRequirements(
  ctx: Pick<GenericFunctionContext, "caller" | "asCaller">,
): Promise<PublishedRequirement[]> {
  if (ctx.caller.kind !== "person")
    throw new TypeError("A person session is required.");
  const client = ctx.asCaller.requirements as {
    list(
      recordType: string,
      options: Record<string, unknown>,
    ): Promise<ListPage>;
  };
  const answer = await client.list("requirement", {
    accessProfile: "partner-reader",
    limit: 100,
  });
  if (answer.nextCursor)
    throw new Error("The catalog exceeded the bounded export page.");
  const items = answer.items ?? [];
  const published: PublishedRequirement[] = [];
  for (const item of items) {
    const data = item.data ?? {};
    if (!isPublishedRequirement(data)) {
      throw new Error("BReg returned an incomplete published requirement.");
    }
    published.push(data);
  }
  return published.sort((left, right) =>
    left.reference.localeCompare(right.reference, "en"),
  );
}

export function filterRequirements(
  requirements: PublishedRequirement[],
  url: URL,
): PublishedRequirement[] {
  const query = (url.searchParams.get("query") ?? "")
    .trim()
    .toLocaleLowerCase("en");
  const jurisdiction = (url.searchParams.get("jurisdiction") ?? "").trim();
  const instrument = (url.searchParams.get("instrument") ?? "").trim();
  const sector = (url.searchParams.get("sector") ?? "").trim();
  return requirements.filter((item) => {
    if (jurisdiction && item.jurisdiction !== jurisdiction) return false;
    if (instrument && item.instrumentType !== instrument) return false;
    if (sector && item.sector !== sector) return false;
    if (!query) return true;
    return [
      item.reference,
      item.title,
      item.summary,
      item.issuingAgency,
      item.legalBasis,
    ]
      .join("\n")
      .toLocaleLowerCase("en")
      .includes(query);
  });
}

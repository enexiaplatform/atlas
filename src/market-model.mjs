/** @typedef {{id:string,title:string,asset_type:string,lifecycle_status:string,verification_status:string,version:number,structured_content:Record<string,string>,evidence_count:number}} MarketRecord */

/** @param {MarketRecord} record @param {string} key */
export const field = (record, key) =>
  record.structured_content[key]?.trim() || "";
/** @param {MarketRecord} record */
const priceFields = [
  "Confirmed price",
  "Price",
  "Quoted price",
  "Estimate",
  "Estimated price",
];
export const hasPrice = (record) =>
  priceFields.some((key) => amount(field(record, key), ""));

/** @param {string} value @param {string} declared */
function amount(value, declared) {
  // Parse explicit three-letter currencies, or numbers with a recorded shared unit.
  const match =
    /^(?:([A-Z]{3})\s+)?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?\s*([KMB])?(?:\s+([A-Z]{3}))?$/.exec(
      value,
    );
  if (!match || (match[1] && match[5])) return null;
  const unit = match[1] || match[5] || declared;
  if (declared && unit !== declared) return null;
  const factor =
    match[4] === "B"
      ? 1e9
      : match[4] === "M"
        ? 1e6
        : match[4] === "K"
          ? 1e3
          : 1;
  const number =
    Number(match[2].replaceAll(",", "") + (match[3] ? "." + match[3] : "")) *
    factor;
  return Number.isFinite(number) && number <= Number.MAX_SAFE_INTEGER
    ? { number, unit }
    : null;
}

/** @param {Omit<MarketRecord,"evidence_count">} record */
export function sizingFor(record) {
  if (
    record.asset_type !== "Market Sizing" ||
    ["Archived", "Superseded"].includes(record.lifecycle_status)
  )
    return null;
  const f = record.structured_content;
  const methodology = f.Methodology?.trim(),
    assumptions = f.Assumptions?.trim(),
    sources = f.Sources?.trim(),
    date = f["As of"]?.trim();
  const documented = (value) =>
    value &&
    !/^(?:unknown|pending|not recorded|n\/a|tbd|none|awaiting\b.*)$/i.test(
      value,
    );
  if (
    !documented(methodology) ||
    !documented(sources) ||
    !documented(assumptions) ||
    !date ||
    !/^\d{4}-\d{2}-\d{2}$/.test(date)
  )
    return null;
  const parsedDate = new Date(date + "T00:00:00Z");
  if (
    !Number.isFinite(+parsedDate) ||
    parsedDate.toISOString().slice(0, 10) !== date
  )
    return null;
  const declared = f.Currency?.trim() || f.Unit?.trim() || "";
  const values = ["TAM", "SAM", "SOM"].map((label) => ({
    label,
    input: f[label]?.trim() || "",
    parsed: amount(f[label]?.trim() || "", declared),
  }));
  const [tam, sam, som] = values.map((x) => x.parsed);
  if (
    !tam ||
    !sam ||
    !som ||
    !documented(tam.unit) ||
    tam.number <= 0 ||
    tam.number < sam.number ||
    sam.number < som.number ||
    tam.unit !== sam.unit ||
    tam.unit !== som.unit
  )
    return null;
  return {
    assetId: record.id,
    version: record.version,
    title: record.title,
    verification: record.verification_status,
    date,
    methodology,
    assumptions,
    sources,
    unit: tam.unit,
    values: values.map((x) => ({
      label: x.label,
      input: x.input,
      value: x.parsed?.number ?? 0,
    })),
  };
}

/** @param {MarketRecord[]} records @param {(record:MarketRecord)=>string} key */
export function buckets(records, key) {
  /** @type {Map<string,MarketRecord[]>} */
  const groups = new Map();
  for (const record of records) {
    const label = key(record) || "Not recorded";
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label)?.push(record);
  }
  return Array.from(groups, ([label, records]) => ({ label, records })).sort(
    (a, b) =>
      b.records.length - a.records.length || a.label.localeCompare(b.label),
  );
}

/** @param {MarketRecord[]} records @param {{query:string,geography:string,segment:string,type:string,verification:string}} filters */
export function filterMarket(records, filters) {
  const query = filters.query.trim().toLowerCase();
  return records.filter(
    (record) =>
      (!filters.geography ||
        (field(record, "Geography") || "Not recorded") === filters.geography) &&
      (!filters.segment ||
        (field(record, "Segment") || "Not recorded") === filters.segment) &&
      (!filters.type || record.asset_type === filters.type) &&
      (!filters.verification ||
        record.verification_status === filters.verification) &&
      (!query ||
        [record.title, ...Object.values(record.structured_content)].some(
          (value) => value.toLowerCase().includes(query),
        )),
  );
}

/** @param {MarketRecord[]} records */
export function marketModel(records) {
  const institutions = records.filter(
    (a) => a.asset_type === "Customer / Institution Profile",
  );
  const competitors = records.filter(
    (a) => a.asset_type === "Competitor Profile",
  );
  const products = records.filter(
    (a) =>
      a.asset_type === "Product Profile" ||
      a.asset_type === "Product Comparison",
  );
  const pricing = records.filter(
    (a) => a.asset_type === "Pricing Intelligence",
  );
  const sizing = records.filter((a) => a.asset_type === "Market Sizing");
  return {
    institutions,
    competitors,
    products,
    pricing,
    withPrice: pricing.filter(hasPrice),
    sourcedPricing: pricing.filter((a) => {
      const date = field(a, "Date") || field(a, "As of");
      const currency = field(a, "Currency");
      const parsed = new Date(date + "T00:00:00Z");
      return (
        /^[A-Z]{3}$/.test(currency) &&
        Number.isFinite(+parsed) &&
        parsed.toISOString().slice(0, 10) === date &&
        !!(field(a, "Source") || field(a, "Sources")) &&
        priceFields.some((key) => amount(field(a, key), currency))
      );
    }),
    withEvidence: records.filter((a) => a.evidence_count > 0),
    noEvidence: records.filter((a) => a.evidence_count === 0),
    withoutGeography: records.filter((a) => !field(a, "Geography")),
    incompleteSizing: sizing.filter((a) => !sizingFor(a)),
    sizing: sizing.flatMap((a) => {
      const detail = sizingFor(a);
      return detail ? [detail] : [];
    }),
  };
}

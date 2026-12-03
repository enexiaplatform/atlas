import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ChevronRight, FilePlus2, RotateCw } from "lucide-react";
import { api, type Asset, type Detail } from "./data";
import { Field } from "./editor";
import {
  buckets,
  field,
  filterMarket,
  marketModel,
  type MarketRecord,
} from "./market-model.mjs";

const defaults = {
  query: "",
  type: "",
  geography: "",
  segment: "",
  verification: "",
};
type Filter = Exclude<keyof typeof defaults, "query">;
type Group = ReturnType<typeof buckets>[number];
type Show = (label: string, records: MarketRecord[]) => void;
const pageSize = 20;

function Breakdown({
  title,
  groups,
  show,
}: {
  title: string;
  groups: Group[];
  show: Show;
}) {
  const [expanded, setExpanded] = useState(false);
  if (!groups.length)
    return (
      <div className="market-breakdown">
        <h3>{title}</h3>
        <p>No records match.</p>
      </div>
    );
  const top = groups[0].records.length;
  return (
    <div className="market-breakdown">
      <h3>{title}</h3>
      {(expanded ? groups : groups.slice(0, 6)).map(({ label, records }) => (
        <button
          className="market-bar"
          key={label}
          onClick={() => show(title + " / " + label, records)}
        >
          <span>{label}</span>
          <strong>{records.length}</strong>
          <span className="market-track" aria-hidden="true">
            <i style={{ width: (100 * records.length) / top + "%" }} />
          </span>
        </button>
      ))}
      {groups.length > 6 && (
        <button className="link" onClick={() => setExpanded(!expanded)}>
          {expanded ? "Show fewer" : "Show all " + groups.length}
        </button>
      )}
    </div>
  );
}

function Coverage({
  label,
  covered,
  population,
  show,
}: {
  label: string;
  covered: MarketRecord[];
  population: MarketRecord[];
  show: Show;
}) {
  return (
    <button
      className="market-coverage"
      disabled={!covered.length}
      onClick={() => show(label, covered)}
    >
      <span>{label}</span>
      <strong>
        {covered.length} <small>/ {population.length}</small>
      </strong>
      <span className="market-track" aria-hidden="true">
        <i
          style={{
            width:
              (population.length
                ? (100 * covered.length) / population.length
                : 0) + "%",
          }}
        />
      </span>
    </button>
  );
}

export function MarketDashboard({
  base,
  open,
  addRecord,
}: {
  base: string;
  open: (id: string) => void;
  addRecord: (asset: Asset) => void;
}) {
  const [records, setRecords] = useState<MarketRecord[]>();
  const [error, setError] = useState("");
  const [revision, refresh] = useState(0);
  const [filters, setFilters] = useState(defaults);
  const [slice, setSlice] = useState<{ label: string; ids: Set<string> }>();
  const [sizingId, setSizingId] = useState("");
  const [limit, setLimit] = useState(pageSize);
  const [adding, setAdding] = useState("");
  const mounted = useRef(false);
  const results = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    let current = true;
    api<MarketRecord[]>(base + "/market-intelligence")
      .then((value) => {
        if (current) setRecords(value);
      })
      .catch((e) => {
        if (current) setError(e.message);
      });
    return () => {
      current = false;
    };
  }, [base, revision]);
  const visible = useMemo(
    () => filterMarket(records ?? [], filters),
    [records, filters],
  );
  const model = useMemo(() => marketModel(visible), [visible]);
  const chart =
    model.sizing.find((item) => item.assetId === sizingId) || model.sizing[0];
  const selected = slice
    ? visible.filter((record) => slice.ids.has(record.id))
    : visible;
  const show: Show = (label, items) => {
    setSlice({ label, ids: new Set(items.map((r) => r.id)) });
    setLimit(pageSize);
    results.current?.focus();
  };
  function reset() {
    setFilters(defaults);
    setSlice(undefined);
    setLimit(pageSize);
  }
  function update<K extends keyof typeof defaults>(key: K, value: string) {
    setFilters({ ...filters, [key]: value });
    setSlice(undefined);
    setLimit(pageSize);
  }
  function reload() {
    setRecords(undefined);
    setError("");
    setSlice(undefined);
    setLimit(pageSize);
    refresh(revision + 1);
  }
  async function send(record: MarketRecord) {
    setError("");
    setAdding(record.id);
    try {
      const latest = await api<Detail>(base + "/assets/" + record.id);
      if (
        latest.id !== record.id ||
        latest.version !== record.version ||
        ["Archived", "Superseded"].includes(latest.lifecycle_status)
      ) {
        throw Error(
          "This record changed. Refresh the dashboard before adding it to the report.",
        );
      }
      if (mounted.current) addRecord(latest);
    } catch (e) {
      if (mounted.current)
        setError(e instanceof Error ? e.message : "Record unavailable.");
    } finally {
      if (mounted.current) setAdding("");
    }
  }

  const dimensions: [Filter, string, (record: MarketRecord) => string][] = [
    ["geography", "Geography", (a) => field(a, "Geography") || "Not recorded"],
    ["segment", "Segment", (a) => field(a, "Segment") || "Not recorded"],
    ["type", "Record type", (a) => a.asset_type],
    ["verification", "Record verification", (a) => a.verification_status],
  ];

  return (
    <section className="market-dashboard">
      <div className="pagehead">
        <div>
          <h1>Market intelligence</h1>
          <p>
            Coverage of active workspace records. Counts describe the Atlas
            collection.
          </p>
        </div>
        <button onClick={reload} disabled={!!adding || (!records && !error)}>
          <RotateCw size={15} /> Refresh records
        </button>
      </div>
      {error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}
      {!records ? (
        !error && <p role="status">Loading market records…</p>
      ) : (
        <>
          <div className="panel market-controls">
            <Field label="Search market records">
              <input
                value={filters.query}
                onChange={(e) => update("query", e.target.value)}
                placeholder="Title or recorded field"
              />
            </Field>
            {dimensions.map(([key, label, get]) => (
              <Field label={label} key={key}>
                <select
                  aria-label={label}
                  value={filters[key]}
                  onChange={(e) => update(key, e.target.value)}
                >
                  <option value="">All</option>
                  {buckets(records, get).map((g) => (
                    <option key={g.label}>{g.label}</option>
                  ))}
                </select>
              </Field>
            ))}
            <button onClick={reset}>Clear filters</button>
          </div>
          <div className="market-strip" aria-label="Market records summary">
            {(
              [
                ["Active records", visible],
                ["Institution profiles", model.institutions],
                ["Competitor profiles", model.competitors],
                ["Evidence linked", model.withEvidence],
              ] as const
            ).map(([label, items]) => (
              <button
                className="panel"
                key={label}
                disabled={!items.length}
                onClick={() => show(label, items)}
              >
                <span>{label}</span>
                <strong>{items.length}</strong>
                <ArrowDown size={14} />
              </button>
            ))}
          </div>
          {!visible.length && (
            <p className="notice" role="status">
              {records.length
                ? "No records match these filters."
                : "Add market, product or institution records to start a dashboard."}
            </p>
          )}

          <div className="market-grid">
            <section className="panel reader">
              <h2>Market structure</h2>
              <Breakdown
                title="Recorded segments"
                groups={buckets(visible, (a) => field(a, "Segment"))}
                show={show}
              />
              <Breakdown
                title="Recorded geographies"
                groups={buckets(visible, (a) => field(a, "Geography"))}
                show={show}
              />
            </section>
            <section className="panel reader">
              <h2>Institution and customer landscape</h2>
              <Breakdown
                title="Institution types"
                groups={buckets(model.institutions, (a) =>
                  field(a, "Institution type"),
                )}
                show={show}
              />
              <Breakdown
                title="Institution geography"
                groups={buckets(model.institutions, (a) =>
                  field(a, "Geography"),
                )}
                show={show}
              />
            </section>
            <section className="panel reader">
              <h2>Competitor and product portfolio</h2>
              <Breakdown
                title="Recorded competitor portfolios"
                groups={buckets(model.competitors, (a) =>
                  field(a, "Portfolio"),
                )}
                show={show}
              />
              <Breakdown
                title="Product categories"
                groups={buckets(model.products, (a) => field(a, "Category"))}
                show={show}
              />
            </section>
            <section className="panel reader">
              <h2>Pricing intelligence coverage</h2>
              <Coverage
                label="Pricing records with an amount"
                covered={model.withPrice}
                population={model.pricing}
                show={show}
              />
              <Coverage
                label="Amount, currency, date and source recorded"
                covered={model.sourcedPricing}
                population={model.pricing}
                show={show}
              />
              <Breakdown
                title="Recorded pricing currencies"
                groups={buckets(model.pricing, (a) => field(a, "Currency"))}
                show={show}
              />
              <p className="market-note">
                Pricing coverage uses pricing records. Amounts across currencies
                are kept separate.
              </p>
            </section>
            <section className="panel reader">
              <h2>Evidence quality and research gaps</h2>
              <Breakdown
                title="Record verification"
                groups={buckets(visible, (a) => a.verification_status)}
                show={show}
              />
              <Coverage
                label="No linked evidence"
                covered={model.noEvidence}
                population={visible}
                show={show}
              />
              <Coverage
                label="Geography missing"
                covered={model.withoutGeography}
                population={visible}
                show={show}
              />
              <p className="market-note">
                Evidence linkage is measured separately from record
                verification.
              </p>
            </section>
            <section className="panel reader">
              <h2>TAM / SAM / SOM</h2>
              {chart ? (
                <>
                  <Field label="Sizing record">
                    <select
                      aria-label="Sizing record"
                      value={chart.assetId}
                      onChange={(e) => setSizingId(e.target.value)}
                    >
                      {model.sizing.map((item) => (
                        <option key={item.assetId} value={item.assetId}>
                          {item.title}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <p className="market-note">
                    Recorded estimates · {chart.unit} · {chart.date} · v
                    {chart.version} · {chart.verification}
                  </p>
                  {chart.values.map((item) => (
                    <div className="market-sizer" key={item.label}>
                      <strong>{item.label}</strong>
                      <span>{item.input}</span>
                      <span className="market-track" aria-hidden="true">
                        <i
                          style={{
                            width:
                              (100 * item.value) / chart.values[0].value + "%",
                          }}
                        />
                      </span>
                    </div>
                  ))}
                  <details className="market-method">
                    <summary>Methodology, assumptions and sources</summary>
                    <p>
                      <strong>Assumptions</strong> {chart.assumptions}
                    </p>
                    <p>
                      <strong>Methodology</strong> {chart.methodology}
                    </p>
                    <p>
                      <strong>Sources</strong> {chart.sources}
                    </p>
                  </details>
                  <button className="link" onClick={() => open(chart.assetId)}>
                    Open sizing record <ChevronRight size={15} />
                  </button>
                </>
              ) : (
                <p>
                  No comparable sizing estimate matches these filters. A chart
                  requires three ordered amounts in one unit, a date,
                  methodology, assumptions and recorded sources.
                </p>
              )}
              {!!model.incompleteSizing.length && (
                <button
                  className="link"
                  onClick={() =>
                    show("Sizing records with gaps", model.incompleteSizing)
                  }
                >
                  {model.incompleteSizing.length} sizing records with gaps
                </button>
              )}
            </section>
          </div>

          <section className="panel reader market-results">
            <div className="panelhead">
              <h2 ref={results} tabIndex={-1}>
                {slice?.label || "Matching records"}
              </h2>
              {slice && (
                <button
                  onClick={() => {
                    setSlice(undefined);
                    setLimit(pageSize);
                  }}
                >
                  Show all matching records
                </button>
              )}
            </div>
            <p role="status">{selected.length} workspace records</p>
            {selected.slice(0, limit).map((record) => (
              <div className="row market-record" key={record.id}>
                <button className="link" onClick={() => open(record.id)}>
                  {record.title}
                </button>
                <span>
                  {record.asset_type}
                  <small>
                    v{record.version} · {record.verification_status} ·{" "}
                    {record.evidence_count} evidence items
                  </small>
                </span>
                <button
                  aria-label={"Add " + record.title + " to report"}
                  disabled={!!adding}
                  onClick={() => send(record)}
                >
                  <FilePlus2 size={15} />
                  {adding === record.id ? "Checking…" : "Add to report"}
                </button>
              </div>
            ))}
            {limit < selected.length && (
              <button onClick={() => setLimit(limit + pageSize)}>
                Show more records
              </button>
            )}
          </section>
        </>
      )}
    </section>
  );
}

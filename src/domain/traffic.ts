/**
 * Whole-site traffic, through TabAPI's `/domains/{domain}/traffic` Endpoint.
 *
 * The lookup is **by domain**, so a subdomain resolves on its own terms.
 *
 * The shape, measured 2026-12-17 on top.gg, wikipedia.org and traffic.cv:
 *   overview         {month, visits, bounce_rate, pages_per_visit,
 *                     time_on_site_seconds, global_rank, country_rank {country, rank}}
 *   monthly_visits   [{month: "2026-11", visits}], oldest first
 *   traffic_sources  shares as 0–1 fractions, rounded to four decimals
 *   top_regions      [{country, name, share}]
 *   top_keywords     [{name, volume, cpc, estimated_value}]
 *   ai_traffic       visits by AI assistant; its unit is not documented, so it
 *                    is not shown. The gen_ai share is.
 *
 * top_keywords is **not** the ranked-keywords lookup: it holds five keywords by
 * estimated search value with no position, while ranked-keywords reports where
 * the domain actually sits. Two different questions, so two different tables.
 */
/**
 * This lookup's identity. **Written once, here** — service.ts needs it to send
 * the request and persist.ts needs it to recognise whether a recovered Run is a
 * traffic one. Each used to hold its own literal, so changing Provider updated
 * only one of them and the recovery path silently wrote nothing.
 */
export const TRAFFIC_PROVIDER = "tabapi";
export const TRAFFIC_ENDPOINT = "/domains/{domain}/traffic";

/** The Endpoint's maximum. The price grows per month above three, so this is
    also what the price estimate has to count. */
export const TRAFFIC_MONTHS = 12;

/** The one spelling of the input: the cache and the pending record key on it. */
export const trafficInput = (domain: string): { domain: string; months: number } => ({
  domain,
  months: TRAFFIC_MONTHS,
});

export type Engagement = {
  readonly visits: number | null;
  readonly bounceRate: number | null;
  readonly pagesPerVisit: number | null;
  readonly timeOnSite: number | null;
  readonly period: string | null;
};

export type SourceSlice = { readonly key: string; readonly label: string; readonly share: number };
/** One of five top keywords. No position: this endpoint does not report one,
    and inventing a dash-filled column would imply it might. */
export type KeywordSlice = {
  readonly keyword: string;
  readonly volume: number | null;
  readonly cpc: number | null;
};
export type MonthlyPoint = { readonly date: string; readonly visits: number };
export type CountrySlice = { readonly code: string; readonly name: string; readonly share: number };

export type TrafficPanel = {
  readonly engagement: Engagement;
  readonly sources: readonly SourceSlice[];
  readonly monthly: readonly MonthlyPoint[];
  readonly globalRank: number | null;
  readonly countryRank: { readonly code: string; readonly rank: number } | null;
  readonly countries: readonly CountrySlice[];
  readonly keywords: readonly KeywordSlice[];
};

/**
 * Field to channel key and plain-English label. The keys of the first six are
 * the slot keys (see CHANNEL_SLOT in palette.ts).
 *
 * **This is not a whitelist.** A field missing from it is still shown, under a
 * name made from the field. Reading only known fields once dropped channels
 * without a trace: their share was absorbed into "Not attributed", which looked
 * like the Provider withholding it.
 */
const CHANNELS: Readonly<Record<string, readonly [key: string, label: string]>> = {
  direct: ["direct", "Direct"],
  search: ["search", "Search"],
  referrals: ["referrals", "Referrals"],
  social: ["social", "Social"],
  paid_referrals: ["paidReferrals", "Paid referrals"],
  mail: ["mail", "Mail"],
  gen_ai: ["genAi", "AI assistants"],
  affiliate: ["affiliate", "Affiliate"],
};

/**
 * Fields that are not channels of their own:
 *  - the organic and paid halves are already inside `search` and `social`, so
 *    adding them would count those visits twice;
 *  - "other" is the part attributed to no channel, which is the shortfall Donut
 *    computes. A row of its own would say the same thing twice.
 */
const NOT_A_CHANNEL = new Set([
  "search_organic",
  "search_paid",
  "social_organic",
  "social_paid",
  "other",
]);

/** An unfamiliar field still has to be displayable: `display_ads` becomes
    "Display ads". */
const humanise = (key: string): string => {
  const words = key.replace(/_+/g, " ").trim().toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

const record = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

const list = (value: unknown): readonly Record<string, unknown>[] =>
  Array.isArray(value) ? value.map(record) : [];

export function extractTraffic(output: unknown): TrafficPanel | null {
  const row = record(output);
  const overview = record(row["overview"]);

  /*
   * A month at zero is a measurement, not a gap. A new site reads 0, 0, 274,
   * and that rise is the whole story; dropping the zeros left a single dot with
   * nothing to compare it to. The Endpoint can return fewer months than asked
   * for, and the missing ones are not filled in: nobody measured them.
   */
  const monthly = list(row["monthly_visits"])
    .flatMap((item) => {
      const month = item["month"];
      const visits = num(item["visits"]);
      return typeof month !== "string" ||
        !/^\d{4}-\d{2}$/.test(month) ||
        visits === null ||
        visits < 0
        ? []
        : [{ date: `${month}-01`, visits }];
    })
    .sort((a, b) => a.date.localeCompare(b.date));

  const latest = monthly.at(-1);
  const visits = num(overview["visits"]) ?? latest?.visits ?? null;
  const month = overview["month"];
  // With no visits there is no behaviour to measure. The Provider sends zeros
  // there, and a 0% bounce rate would read as an excellent one.
  const behaviour = (key: string) => (visits === 0 ? null : num(overview[key]));
  const engagement: Engagement = {
    visits,
    bounceRate: behaviour("bounce_rate"),
    pagesPerVisit: behaviour("pages_per_visit"),
    timeOnSite: behaviour("time_on_site_seconds"),
    period:
      typeof month === "string" ? monthName(`${month}-01`) : latest ? monthName(latest.date) : null,
  };

  const sources = Object.entries(record(row["traffic_sources"]))
    .flatMap(([field, value]) => {
      const share = num(value);
      if (share === null || share <= 0 || NOT_A_CHANNEL.has(field)) return [];
      const [key, label] = CHANNELS[field] ?? [field, humanise(field)];
      return [{ key, label, share }];
    })
    .sort((a, b) => b.share - a.share);

  const globalRank = num(overview["global_rank"]);
  const country = record(overview["country_rank"]);
  const countryRank = num(country["rank"]);
  const countryCode = country["country"];

  const keywords = list(row["top_keywords"])
    .flatMap((item) => {
      const name = item["name"];
      if (typeof name !== "string" || name.trim() === "") return [];
      // The Provider sends 0 both for "nobody bids" and for "no figure"
      // (measured: a keyword whose source CPC is null), so 0 claims nothing.
      const cpc = num(item["cpc"]);
      return [{ keyword: name, volume: num(item["volume"]), cpc: cpc === 0 ? null : cpc }];
    })
    .slice(0, 5);

  const countries = list(row["top_regions"])
    .flatMap((item) => {
      const share = num(item["share"]);
      const code = item["country"];
      if (share === null || typeof code !== "string") return [];
      const name = item["name"];
      return [{ code, name: typeof name === "string" ? name : code, share }];
    })
    .slice(0, 5);

  /*
   * A miss comes back as a structurally complete answer whose figures are all
   * null or 0, even for a domain that does not exist, so field presence cannot
   * decide it. Any month above zero is a hit: a site whose visits have since
   * fallen to nothing has a history worth showing.
   */
  const tracked =
    (globalRank !== null && globalRank > 0) ||
    (visits !== null && visits > 0) ||
    monthly.some((point) => point.visits > 0);
  return !tracked
    ? null
    : {
        engagement,
        sources,
        monthly,
        globalRank,
        countryRank:
          countryRank !== null && typeof countryCode === "string"
            ? { code: countryCode, rank: countryRank }
            : null,
        countries,
        keywords,
      };
}

/** "2024-10-01" becomes "October 2024". */
function monthName(iso: string): string {
  const date = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(date.getTime())
    ? iso
    : date.toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
}

function num(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string" || value.trim() === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function compact(value: number): string {
  return new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 2 }).format(
    value,
  );
}

/**
 * Seconds to HH:MM:SS.
 * Seconds **truncate** rather than round — a duration is read like a clock, so
 * 384.66s is 06:24 and not 06:25.
 */
export function duration(seconds: number): string {
  const whole = Math.floor(seconds);
  const h = Math.floor(whole / 3600);
  const m = Math.floor((whole % 3600) / 60);
  const s = whole % 60;
  const ss = String(s).padStart(2, "0");
  // With units. `11:03` reads as a clock time; `11m 03s` does not.
  // Under an hour the hours are omitted — two digits that are always 0 only
  // make a reader count them first.
  return h > 0 ? `${h}h ${String(m).padStart(2, "0")}m` : `${m}m ${ss}s`;
}

export const percent = (share: number): string => `${(share * 100).toFixed(2)}%`;

/**
 * Reads a string printed by compact() back to a number: "51.9M" to 51900000.
 *
 * Why read it back rather than store the raw number in the payload as well:
 * **caches outlive extension versions** (PanelEntry carries no version, and the
 * TTL is 7 days). Adding a new field would leave every already-purchased result
 * uncoloured until it expired — the copy someone paid for looking the worst.
 * Reading it back takes effect on every existing cache immediately.
 *
 * The precision is ample: the bands are **orders of magnitude** apart, and at
 * most the last decimal place is lost here. Anything unrecognised returns NaN so
 * toneOf falls to neutral — inventing a number would be far worse than not
 * colouring it.
 */
export function parseCompact(text: string): number {
  const match = /^([\d,]+(?:\.\d+)?)\s*([KMBT])?$/i.exec(text.trim());
  if (!match?.[1]) return Number.NaN;
  const size = { k: 1e3, m: 1e6, b: 1e9, t: 1e12 }[match[2]?.toLowerCase() ?? ""] ?? 1;
  const value = Number(match[1].replace(/,/g, ""));
  return Number.isFinite(value) ? value * size : Number.NaN;
}

export const monthLabel = (iso: string): string => {
  const date = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(date.getTime())
    ? iso
    : date.toLocaleString("en-US", { month: "short", timeZone: "UTC" });
};

import { expect, it } from "vitest";
import { extractTraffic } from "../traffic.js";

/*
 * Measured 2026-12-17, run fc776a59 (top.gg, 12 months, $0.0132), with the
 * history cut to three months. This is the Provider's real shape, so a rename
 * upstream fails here rather than as a silently empty section.
 */
const TOP_GG = {
  domain: "top.gg",
  title: "Support Server Discord Servers | The #1 Discord Server List",
  description: null,
  overview: {
    month: "2026-11",
    visits: 6334074,
    bounce_rate: 0.5848006537581434,
    global_rank: 11042,
    country_rank: { rank: 7034, country: "US" },
    pages_per_visit: 2.2940201369616333,
    time_on_site_seconds: 67.48793617195932,
  },
  ai_traffic: { trends: [{ name: "chatgpt.com", history: [{ date: "2026-11-01", value: 77.9 }] }] },
  top_regions: [
    { name: "United States", share: 0.2845, country: "US" },
    { name: "India", share: 0.0668, country: "IN" },
  ],
  top_keywords: [
    { cpc: 2.69, name: "discord bots", volume: 50960, estimated_value: 59490 },
    { cpc: 0, name: "chinax", volume: 1210, estimated_value: 1060 },
  ],
  monthly_visits: [
    { month: "2026-09", visits: 6824155 },
    { month: "2026-10", visits: 6823244 },
    { month: "2026-11", visits: 6334074 },
  ],
  traffic_sources: {
    mail: 0.003,
    other: 0,
    direct: 0.6214,
    gen_ai: 0.0035,
    search: 0.1804,
    social: 0.1698,
    affiliate: 0,
    referrals: 0.0205,
    search_paid: 0.0007,
    social_paid: 0.0005,
    paid_referrals: 0.0013,
    search_organic: 0.1797,
    social_organic: 0.1693,
  },
};

const sourcesOf = (traffic_sources: Record<string, number | null>) =>
  extractTraffic({ ...TOP_GG, traffic_sources })?.sources ?? [];

it("reads a measured answer", () => {
  const panel = extractTraffic(TOP_GG);
  expect(panel).toMatchObject({
    engagement: {
      visits: 6334074,
      bounceRate: 0.5848006537581434,
      pagesPerVisit: 2.2940201369616333,
      timeOnSite: 67.48793617195932,
      period: "November 2026",
    },
    globalRank: 11042,
    countryRank: { code: "US", rank: 7034 },
    countries: [
      { code: "US", name: "United States", share: 0.2845 },
      { code: "IN", name: "India", share: 0.0668 },
    ],
  });
  expect(panel?.monthly).toEqual([
    { date: "2026-09-01", visits: 6824155 },
    { date: "2026-10-01", visits: 6823244 },
    { date: "2026-11-01", visits: 6334074 },
  ]);
});

/* search and social are totals that already hold their organic and paid halves.
   Counting the halves too put the ring at 135% of the visits. */
it("counts each visit once, and names the AI assistants' share", () => {
  const sources = sourcesOf(TOP_GG.traffic_sources);
  expect(sources.map((slice) => slice.label)).toEqual([
    "Direct",
    "Search",
    "Social",
    "Referrals",
    "AI assistants",
    "Mail",
    "Paid referrals",
  ]);
  expect(sources.reduce((sum, slice) => sum + slice.share, 0)).toBeCloseTo(1, 3);
});

/* Reading only known fields once lost channels silently: the share went into
   "Not attributed", which looked like the Provider withholding it. */
it("shows a channel nobody has ever seen rather than swallowing it", () => {
  expect(sourcesOf({ direct: 0.6, display_ads: 0.4 }).map((slice) => slice.label)).toEqual([
    "Direct",
    "Display ads",
  ]);
});

/* "Other" is not a channel but the unclassified part — left to the shortfall
   Donut computes, rather than taking a grey row of its own. */
it("leaves Other, unknown and zero shares to the unattributed remainder", () => {
  expect(
    sourcesOf({ direct: 0.5, mail: null, social: 0, other: 0.5 }).map((slice) => slice.key),
  ).toEqual(["direct"]);
});

/* Measured on traffic.cv: the source had no CPC for this keyword and the
   Provider sent 0, so $0.00 would claim a figure nobody has. */
it("does not print a zero CPC as a price", () => {
  expect(extractTraffic(TOP_GG)?.keywords).toEqual([
    { keyword: "discord bots", volume: 50960, cpc: 2.69 },
    { keyword: "chinax", volume: 1210, cpc: null },
  ]);
});

/** A keyword with no name is not a keyword; the rest of the list still stands. */
it("drops a nameless keyword rather than rendering an empty row", () => {
  const panel = extractTraffic({
    ...TOP_GG,
    top_keywords: [
      { name: "", volume: 5, cpc: 1 },
      { name: "npm", volume: 10, cpc: 1 },
    ],
  });
  expect(panel?.keywords).toEqual([{ keyword: "npm", volume: 10, cpc: 1 }]);
});

/* Measured on youxihun.top, run 0a59dda9: nothing this month, 6,765 in August.
   The Provider sends 0 for every figure, and a 0% bounce rate reads as "good". */
const FADED = {
  ...TOP_GG,
  overview: {
    month: "2026-11",
    visits: 0,
    bounce_rate: 0,
    global_rank: null,
    country_rank: null,
    pages_per_visit: 0,
    time_on_site_seconds: 0,
  },
  top_regions: [],
  top_keywords: [],
  traffic_sources: { direct: 0, search: 0 },
};

it("keeps the history of a site with no visits now, without inventing behaviour", () => {
  const panel = extractTraffic({
    ...FADED,
    monthly_visits: [
      { month: "2026-08", visits: 6765 },
      { month: "2026-09", visits: 0 },
      { month: "2026-11", visits: 0 },
    ],
  });
  expect(panel?.engagement).toEqual({
    visits: 0,
    bounceRate: null,
    pagesPerVisit: null,
    timeOnSite: null,
    period: "November 2026",
  });
  // Zeros are measurements and stay; October was not reported and is not made up.
  expect(panel?.monthly).toEqual([
    { date: "2026-08-01", visits: 6765 },
    { date: "2026-09-01", visits: 0 },
    { date: "2026-11-01", visits: 0 },
  ]);
});

/** A domain nobody measured comes back complete, with a zero in every month. */
it("treats an answer of zeros as not tracked", () => {
  expect(
    extractTraffic({ ...FADED, monthly_visits: [{ month: "2026-11", visits: 0 }] }),
  ).toBeNull();
  expect(extractTraffic(null)).toBeNull();
});

import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { act } from "react-dom/test-utils";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { toneOf } from "../../domain/thresholds.js";
import { BarRows, Donut, Meter } from "../charts.jsx";
import { assignSlots } from "../palette.js";

beforeAll(() => vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true));
afterAll(() => vi.unstubAllGlobals());

async function render(node: React.ReactElement) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(node));
  return container;
}

const CHANNELS = ["direct", "search", "referrals", "social", "paidReferrals", "mail"] as const;

const donutOf = (order: readonly string[]) => {
  const slots = assignSlots(order);
  return createElement(Donut, {
    slices: order.map((key) => {
      const slot = slots.get(key);
      // Share only sets arc length; this test is about colour, so split evenly.
      const base = { key, label: key, share: 1 / order.length };
      return slot === undefined ? base : { ...base, slot };
    }),
  });
};

const legendRows = (container: HTMLElement) =>
  [...container.querySelectorAll("li")].map((li) => li.textContent ?? "");

const arcs = (container: HTMLElement) => [
  ...container.querySelectorAll<SVGPathElement>(".recharts-sector"),
];

/** Each channel's fill, matched to the list by position. */
const arcFills = (container: HTMLElement) =>
  new Map(
    arcs(container).map((arc, index) => [
      container.querySelectorAll("li span:nth-child(2)")[index]?.textContent ?? "",
      arc.getAttribute("fill"),
    ]),
  );

/*
 * sources is **sorted by share**, so the same channel sits at a different index
 * for a different domain or a different month. Keyed by index, Search dropping
 * to third would change colour — while it is still Search.
 * This test pins colour to the key rather than the index.
 */
it("gives a channel the same colour no matter where it sorts", async () => {
  const first = arcFills(await render(donutOf(CHANNELS)));
  const second = arcFills(await render(donutOf([...CHANNELS].reverse())));

  expect(first.size).toBe(CHANNELS.length);
  for (const channel of CHANNELS) expect(second.get(channel)).toBe(first.get(channel));
  // And the six channels get six **different** slots.
  expect(new Set(first.values()).size).toBe(CHANNELS.length);
});

/* Caches outlive extension versions, and a Provider may add channels. An
   unfamiliar key still has to render. */
it("still renders a channel it has never seen", async () => {
  const container = await render(donutOf(["search", "someFutureChannel"]));
  const classes = [...arcFills(container).values()];
  expect(classes).toHaveLength(2);
  for (const value of classes) expect(value).toMatch(/--color-chart-[1-6]/);
});

it.each([
  [15, "neutral"],
  [45, "warn"],
  [75, "bad"],
])("shows a spam score of %i as %s", async (score, expected) => {
  const container = await render(
    createElement(Meter, {
      value: score,
      label: "Spam score",
      tone: toneOf("spam-score", score),
    }),
  );
  expect(container.querySelector("[role=meter]")?.getAttribute("data-tone")).toBe(expected);
});

/* Without an accessible name, a screen reader announces role="meter" as a bare
   number. */
it("names every meter", async () => {
  const container = await render(
    createElement(Meter, { value: 71, label: "Domain Rating", valueText: "71 out of 100" }),
  );
  const meter = container.querySelector("[role=meter]");
  expect(meter?.getAttribute("aria-label")).toBe("Domain Rating");
  expect(meter?.getAttribute("aria-valuetext")).toBe("71 out of 100");
});

/*
 * The Provider does not guarantee all six channels. The shortfall must **have a
 * name**.
 *
 * It used to be the track colour showing through: an unexplained gap in the ring
 * with no matching legend row — which simply looked like a rendering fault. It
 * now has a colour, a label and a percentage like any other segment.
 */
it("names the share the Provider did not attribute", async () => {
  const container = await render(
    createElement(Donut, {
      slices: [
        { key: "direct", label: "Direct", share: 0.7723, slot: 0 },
        { key: "referrals", label: "Referrals", share: 0.0805, slot: 2 },
        { key: "mail", label: "Mail", share: 0.0293, slot: 5 },
      ],
    }),
  );
  const rows = legendRows(container);
  expect(rows).toHaveLength(4);
  expect(rows[3]).toContain("Not attributed");
  expect(rows[3]).toContain("11.79%");

  // The ring closes as a result: four arcs, not three and a gap.
  expect(arcFills(container).size).toBe(4);
});

it("leaves a complete whole alone", async () => {
  const container = await render(
    createElement(Donut, {
      slices: [
        { key: "direct", label: "Direct", share: 0.6, slot: 0 },
        { key: "search", label: "Search", share: 0.4, slot: 1 },
      ],
    }),
  );
  expect(legendRows(container)).toHaveLength(2);
});

it("ignores a rounding-sized remainder", async () => {
  const container = await render(
    createElement(Donut, {
      slices: [
        { key: "direct", label: "Direct", share: 0.6, slot: 0 },
        { key: "search", label: "Search", share: 0.3999, slot: 1 },
      ],
    }),
  );
  expect(legendRows(container)).toHaveLength(2);
});

/*
 * An unfamiliar channel **must not** collide with a known one's colour.
 *
 * This is exactly what the old slotOf got wrong: search takes its pinned slot 1,
 * while video is unfamiliar and falls back to index 1 — two arcs and two legend
 * dots in one colour, at which point colour is no longer identity.
 */
it("never gives two channels the same colour", async () => {
  for (const order of [
    ["search", "video"],
    ["direct", "search", "aiAssistants"],
    ["mail", "unknownOne", "unknownTwo", "direct"],
  ]) {
    const classes = [...arcFills(await render(donutOf(order))).values()];
    expect(new Set(classes).size, order.join("+")).toBe(order.length);
  }
});

/* The same set of channels gets the same colours whatever order they arrive in. */
it("assigns the same colours regardless of input order", () => {
  const keys = ["direct", "mail", "somethingNew", "search"];
  const a = assignSlots(keys);
  const b = assignSlots([...keys].reverse());
  for (const key of keys) expect(b.get(key)).toBe(a.get(key));
});

/*
 * The palette has six colours. A seventh channel **must not borrow** a known
 * one's.
 *
 * assignSlots' loop used to exit once every slot was taken and write the current
 * next anyway — so with six known channels holding 0-5, aiAssistants received
 * slot 0 and was painted Direct's blue. It now gets no slot and Donut renders it
 * in the neutral grey, which says "this one has no colour of its own" rather
 * than impersonating Direct. Its name and share stay in the legend as before.
 */
it("never lends a known channel's colour to an overflow one", async () => {
  const order = [
    "direct",
    "search",
    "referrals",
    "social",
    "paidReferrals",
    "mail",
    "aiAssistants",
    "affiliate",
  ];
  const classes = arcFills(await render(donutOf(order)));
  expect(classes.size).toBe(order.length);

  const named = order.slice(0, 6).map((key) => classes.get(key));
  // The six known channels each get their own colour, with no repeats.
  expect(new Set(named).size).toBe(6);
  for (const overflow of ["aiAssistants", "affiliate"]) {
    expect(classes.get(overflow), overflow).toBe("var(--color-chart-rest)");
    expect(named, overflow).not.toContain(classes.get(overflow));
  }
});

/* Shares come from the Provider, so they can sum past 1. Every channel still
   gets an arc, and its own share in the list. */
it("draws every channel when shares overflow", async () => {
  const container = await render(
    createElement(Donut, {
      slices: [
        { key: "a", label: "a", share: 0.8, slot: 0 },
        { key: "b", label: "b", share: 0.8, slot: 1 },
      ],
    }),
  );
  expect(arcs(container)).toHaveLength(2);
  expect(legendRows(container)).toEqual(["a80.00%", "b80.00%"]);
});

/* A 0.03% channel is under a pixel, so it gets a floor, and the floor must not
   shrink a majority to under half the ring. */
it("keeps the smallest channel visible", async () => {
  const container = await render(
    createElement(Donut, {
      slices: [
        { key: "big", label: "big", share: 0.9997, slot: 0 },
        { key: "tiny", label: "tiny", share: 0.0003, slot: 1 },
      ],
    }),
  );
  const points =
    arcs(container)[1]
      ?.getAttribute("d")
      ?.match(/-?[\d.]+/g)
      ?.map(Number) ?? [];
  // M x1,y1 A rx,ry,0,0,1, x2,y2: the outer edge, from start to end.
  const [x1 = 0, y1 = 0, , , , , , x2 = 0, y2 = 0] = points;
  expect(Math.hypot(x2 - x1, y2 - y1)).toBeGreaterThan(3);

  const mixed = await render(
    createElement(Donut, {
      slices: [0.5213, 0.2432, 0.1044, 0.0935, 0.0229, 0.0116, 0.003].map((share, slot) => ({
        key: String(slot),
        label: String(slot),
        share,
        slot,
      })),
    }),
  );
  // The large-arc flag of the outer edge: 1 means more than half a turn.
  expect(arcs(mixed)[0]?.getAttribute("d")).toMatch(/A\s*[\d.]+,[\d.]+,0,\s*1,/);
});

const barWidths = (container: HTMLElement) =>
  [...container.querySelectorAll(".recharts-bar-rectangle path")].map((bar) =>
    Number(bar.getAttribute("width")),
  );

/* Against the largest row, 44.73% would fill the track and read as everything. */
it("scales country bars to the whole, and prints every name and share", async () => {
  const container = await render(
    createElement(BarRows, {
      label: "Visitors by country",
      rows: [
        { key: "US", label: "United States", share: 0.4 },
        { key: "IN", label: "India", share: 0.1 },
      ],
    }),
  );
  const [us = 0, india = 0] = barWidths(container);
  const track = Number(
    container.querySelector("path.recharts-bar-background-rectangle")?.getAttribute("width"),
  );
  expect(us / track).toBeCloseTo(0.4);
  expect(india / track).toBeCloseTo(0.1);
  for (const text of ["United States", "40.00%", "India", "10.00%"])
    expect(container.textContent).toContain(text);
  expect(container.querySelector("[role=img]")?.getAttribute("aria-label")).toBe(
    "Visitors by country: United States 40.00%, India 10.00%",
  );
});

it("fills a meter to its score, and leaves zero empty", async () => {
  const meter = (value: number) =>
    render(createElement(Meter, { value, label: "Domain Rating", tone: "good" }));
  const container = await meter(50);
  expect(barWidths(container)).toEqual([48]);
  expect(container.querySelector(".recharts-bar-rectangle path")?.getAttribute("fill")).toBe(
    "var(--color-good)",
  );
  expect(barWidths(await meter(0)).filter((width) => width > 0)).toEqual([]);
});

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MonthlyVisits, Readout } from "../charts.jsx";

let root: Root;
let container: HTMLElement;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const year = (visits: readonly number[]) =>
  visits.map((value, index) => ({
    date: new Date(Date.UTC(2025, 11 + index, 1)).toISOString().slice(0, 10),
    visits: value,
  }));
/* github.com, measured 2026-12-17, run 1c3a62a4: the newest two months are
   almost level, which is where the hand-drawn labels collided. */
const GITHUB = year([
  504040936, 542606947, 534773149, 634285609, 631004092, 636075828, 615239605, 637885711, 649321442,
  645466516, 745628929, 744024923,
]);
const draw = (points: ReturnType<typeof year>) =>
  act(async () => root.render(createElement(MonthlyVisits, { points })));
const texts = () => [...container.querySelectorAll("svg text")].map((node) => node.textContent);

it("puts the scale on an axis from zero, not a figure beside each month", async () => {
  await draw(GITHUB);
  const figures = texts().filter((text) => /^\d/.test(text ?? ""));
  expect(figures).toContain("0");
  expect(figures.length).toBeLessThanOrEqual(5);
  expect(figures).not.toContain("745.63M");
  expect(texts()).toContain("Nov");
});

it("gives every month and its exact figure to assistive technology", async () => {
  await draw(GITHUB);
  const label = container.querySelector("figure")?.getAttribute("aria-label");
  expect(label).toContain("Dec 504,040,936");
  expect(label).toContain("Nov 744,024,923");
});

it("names the month, year and exact figure in the tooltip", async () => {
  await act(async () =>
    root.render(createElement(Readout, { point: { date: "2026-10-01", visits: 745628929 } })),
  );
  expect(container.textContent).toBe("745,628,929Oct 2026");
});

/* An untracked site has months of zero visits, and a new one has a single
   month. Neither may leave the chart without a scale or a mark. */
it("still draws a site with no visits, or only one month", async () => {
  await draw(year([0, 0, 0]));
  expect(container.querySelector(".recharts-area-curve")).not.toBeNull();
  expect(texts()).toContain("0");
  await draw(year([42]));
  expect(container.querySelector(".recharts-area-dot")).not.toBeNull();
});

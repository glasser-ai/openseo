import { expect, it } from "vitest";
import { extractAudit } from "../audit.js";
import { LOOKUPS } from "../lookups.js";
import { DEFAULT_MARKET } from "../markets.js";

/* Shape measured on https://linear.app/, run 05415af4, cut to four checks. */
const check = (title: string, status: string) => ({
  id: title,
  title,
  status,
  message: `${title} message`,
  weight: 1,
});
const output = {
  source: { http_status: 200, resolved_url: "https://linear.app/" },
  score: 80,
  grade: { letter: "B", label: "Good — minor gaps" },
  cap: null,
  totals: { failed: 1, passed: 20, warnings: 1 },
  categories: [
    { id: "structured", name: "Structured Data", score: 25, checks: [check("Schema", "warning")] },
    {
      id: "readability",
      name: "Machine Readability",
      score: null,
      checks: [check("Canonical URL", "failed"), check("llms.txt", "info"), check("SSR", "passed")],
    },
  ],
  report: "# Report",
  warnings: [],
};

it("keeps the score, the areas and only the problems, failures first", () => {
  expect(extractAudit(output)).toEqual({
    score: 80,
    letter: "B",
    label: "Good — minor gaps",
    cap: null,
    passed: 20,
    warnings: 1,
    failed: 1,
    areas: [
      { name: "Structured Data", score: 25 },
      { name: "Machine Readability", score: null },
    ],
    problems: [
      { title: "Canonical URL", status: "failed", message: "Canonical URL message" },
      { title: "Schema", status: "warning", message: "Schema message" },
    ],
    notes: [],
  });
});

it("says why a score is limited, and is empty without a score", () => {
  const cap = { max: 39, reason: "noindex keeps the page out", blocked: true };
  expect(extractAudit({ ...output, cap })?.cap).toEqual({
    reason: "noindex keeps the page out",
    blocked: true,
  });
  // A score of 0 is an answer.
  expect(extractAudit({ ...output, score: 0 })?.score).toBe(0);
  for (const bad of [null, "text", [], {}]) expect(extractAudit(bad)).toBeNull();
});

it("asks about the page, not the domain", () => {
  const audit = LOOKUPS.find((item) => item.id === "ai-readiness")!;
  expect(audit.subject).toBe("page");
  expect(audit.buildInput("https://linear.app/a", DEFAULT_MARKET)).toEqual({
    url: "https://linear.app/a",
  });
});

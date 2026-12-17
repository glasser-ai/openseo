/**
 * An AI readiness audit of one page, cut down to what the card shows. The full
 * answer also carries every passed check and a Markdown report, about 20 KB
 * that would sit in storage for each page; the Run link has them.
 */
export type AuditProblem = {
  readonly title: string;
  readonly status: "failed" | "warning";
  /** What the check found, in the Provider's words. */
  readonly message: string;
};

export type Audit = {
  /** 0–100, after any cap. */
  readonly score: number;
  readonly letter: string;
  readonly label: string;
  /** Why the score has a ceiling; null when it has none. */
  readonly cap: { readonly reason: string; readonly blocked: boolean } | null;
  readonly passed: number;
  readonly warnings: number;
  readonly failed: number;
  /** A null score means that every check in the area was skipped. */
  readonly areas: readonly { readonly name: string; readonly score: number | null }[];
  /** Failed checks first, then warnings, each in the Provider's order. */
  readonly problems: readonly AuditProblem[];
  /** Limits of this audit, such as HTML that could not be fetched. */
  readonly notes: readonly string[];
};

type Json = Record<string, unknown>;
const record = (value: unknown): Json =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Json) : {};
const list = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);
const text = (value: unknown): string => (typeof value === "string" ? value : "");
const number = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;

/** Measured on https://linear.app/, run 05415af4: score 80, grade B. */
export function extractAudit(output: unknown): Audit | null {
  const body = record(output);
  const score = number(body["score"]);
  if (score === null) return null;
  const grade = record(body["grade"]);
  const totals = record(body["totals"]);
  const cap = record(body["cap"]);
  const categories = list(body["categories"]).map(record);
  const checks = categories.flatMap((category) => list(category["checks"]).map(record));
  const problems = (status: AuditProblem["status"]) =>
    checks
      .filter((check) => check["status"] === status)
      .map((check) => ({ title: text(check["title"]), status, message: text(check["message"]) }));
  return {
    score,
    letter: text(grade["letter"]),
    label: text(grade["label"]),
    cap: text(cap["reason"])
      ? { reason: text(cap["reason"]), blocked: cap["blocked"] === true }
      : null,
    passed: number(totals["passed"]) ?? 0,
    warnings: number(totals["warnings"]) ?? 0,
    failed: number(totals["failed"]) ?? 0,
    areas: categories.map((category) => ({
      name: text(category["name"]),
      score: number(category["score"]),
    })),
    problems: [...problems("failed"), ...problems("warning")],
    notes: list(body["warnings"]).map(text).filter(Boolean),
  };
}

import type { Audit } from "../domain/audit.js";
import type { Tone } from "../domain/thresholds.js";
import { CheckList } from "./PageChecks.jsx";
import { Figure } from "./primitives.jsx";

/**
 * Whether AI answer engines can fetch, read and quote the open page, and what
 * to fix first. It sits between crawler access and citations: access is the
 * site's door, this is the page behind it, and citations are the outcome.
 */
export function AiReadiness({ audit }: { readonly audit: Audit }) {
  return (
    <>
      <div className="mt-3 grid grid-cols-3 gap-x-4">
        <Figure hero value={audit.score} caption="Score out of 100" tone={toneOfAudit(audit)} />
        <Figure hero value={audit.failed} caption="Failed checks" />
        <Figure hero value={audit.warnings} caption="Warnings" />
      </div>
      {audit.letter && (
        <p className="mt-3">
          Grade {audit.letter}
          {audit.label && ` · ${audit.label}`}
        </p>
      )}
      {audit.cap && (
        <p className={`mt-2 ${audit.cap.blocked ? "text-bad-text" : "text-warn-text"}`}>
          Score limited: {audit.cap.reason}
        </p>
      )}

      {audit.problems.length > 0 ? (
        <>
          <h3 className="mt-6 font-semibold">What to fix</h3>
          <CheckList
            checks={audit.problems.map((problem) => ({
              label: problem.title,
              value: problem.status === "failed" ? "Failed" : "Warning",
              // A failed check costs points; only a blocked page is absent
              // from AI answers, and the line above says that in red.
              tone: "warn",
              note: problem.message,
            }))}
          />
        </>
      ) : (
        <p className="mt-6">No problems found. {audit.passed} checks passed.</p>
      )}

      <table className="keyword-table mt-6">
        <thead>
          <tr>
            <th scope="col">Area</th>
            <th scope="col">Score</th>
          </tr>
        </thead>
        <tbody>
          {audit.areas.map((area) => (
            <tr key={area.name}>
              <td>{area.name}</td>
              <td>{area.score ?? "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {audit.notes.map((note) => (
        <p key={note} className="mt-3 text-small text-warn-text">
          {note}
        </p>
      ))}
      <p className="mt-3 text-small text-muted-foreground">
        Read from the HTML the server sends, before JavaScript runs. If the site shows automated
        readers a block page, the score describes that page. It does not show whether AI answers
        cite the page.
      </p>
    </>
  );
}

/** The Provider's own grade, not a band of ours. Red only when the page cannot
    appear at all (see thresholds.ts). */
function toneOfAudit({ cap, letter }: Audit): Tone {
  if (cap?.blocked) return "bad";
  if (letter === "A" || letter === "B") return "good";
  return letter === "" ? "neutral" : "warn";
}

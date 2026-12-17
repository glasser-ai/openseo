import { type ReactNode, useEffect, useRef, useState } from "react";
import { type Registration as Record_, rdapViewerUrl } from "../domain/rdap.js";
import { registrableDomain } from "../domain/site.js";
import { toneOf } from "../domain/thresholds.js";
import { TONE_TEXT } from "./palette.js";

type Reply =
  | { kind: "ok"; value: Record_; fetchedAt: number }
  | { kind: "unsupported" }
  | { kind: "failed"; reason: string };

/** The paid lookup, once the free registry had no record. */
export type PaidRegistration = {
  /** Null until it answers, or when the Provider has no dates either. */
  readonly value: Record_ | null;
  /** Nothing to show yet, but an answer is on its way. */
  readonly waiting: boolean;
  /** Price, age, charge, Run link and errors, as on every paid card. */
  readonly foot: ReactNode;
};

/**
 * Registration details. The public RDAP registry is asked first: it costs
 * nothing and needs no Key, so it is there the moment the panel opens. The
 * browser fetches it from the registry directly; it is not relayed through a
 * server of ours.
 *
 * About half of common endings (.io, .co, .de, .jp) have no public registry
 * service. `onMiss` then lets the Report buy the record, which arrives as
 * `paid`. Without a Key `paid` is null and the card says what a Key adds.
 */
export function Registration({
  domain,
  onMiss,
  paid = null,
}: {
  readonly domain: string;
  /** Absent when a paid lookup could not have dates either. */
  readonly onMiss?: (() => void) | undefined;
  readonly paid?: PaidRegistration | null;
}) {
  const [state, setState] = useState<Reply | null>(null);
  const miss = useRef(onMiss);
  miss.current = onMiss;

  useEffect(() => {
    let live = true;
    setState(null);
    void chrome.runtime
      .sendMessage({ type: "openseo:registration", domain })
      .then((reply: Reply | null) => {
        if (!live) return;
        setState(reply ?? { kind: "failed", reason: "no answer" });
        // Only the registry's own miss is worth a purchase. No reply at all is
        // a fault inside the extension, which a paid lookup would also meet.
        if (reply && reply.kind !== "ok") miss.current?.();
      })
      .catch(() => {
        if (live) setState({ kind: "failed", reason: "no answer" });
      });
    return () => {
      live = false;
    };
  }, [domain]);

  // Still asking the registry. Without this the card was absent and then
  // suddenly present, shoving "At a glance" down the panel as it landed.
  if (state === null) return <Placeholder domain={domain} note="free" />;
  if (state.kind === "ok") {
    return (
      <Card domain={domain} note="free">
        <Dates value={state.value} />
        <p className="mt-4 border-t border-border pt-3 text-small text-muted-foreground">
          {state.value.registrar ? `${state.value.registrar} · ` : ""}
          {/*
            The provenance line is the claim; the link is where to check it.

            It named a record and gave no way to open one — the only figures in
            the panel a reader could not trace back. The link goes to a
            **readable copy** of that record, not to the JSON this panel parses:
            see rdapViewerUrl. Same link style as View Run on the paid cards.
          */}
          <a
            href={rdapViewerUrl(domain)}
            target="_blank"
            rel="noopener noreferrer"
            className="underline decoration-muted-foreground/50 underline-offset-3 hover:text-foreground hover:decoration-current"
            title="Read this domain's registry record"
          >
            Public registry record (RDAP) ↗
          </a>
        </p>
      </Card>
    );
  }
  if (paid?.value) {
    return (
      <Card domain={domain}>
        <Dates value={paid.value} />
        {paid.value.registrar && (
          <p className="mt-3 text-small text-muted-foreground">{paid.value.registrar}</p>
        )}
        {paid.foot}
      </Card>
    );
  }
  if (paid?.waiting) return <Placeholder domain={domain}>{paid.foot}</Placeholder>;
  // A miss keeps the card and says why. It used to vanish, on the belief that
  // a TLD without RDAP was rare, so the Overview changed shape on many sites
  // with no reason.
  const ending = registrableDomain(domain).split(".").pop();
  return (
    <Card domain={domain} {...(paid ? {} : { note: "free" })}>
      <p className="mt-3 text-muted-foreground">
        {state.kind === "failed"
          ? `Registration dates are not available: ${state.reason}.`
          : `The .${ending} registry publishes no registration dates that OpenSEO can read.`}
        {!paid && onMiss && " With a glasser Key, OpenSEO looks them up for a small charge."}
      </p>
      {paid?.foot}
    </Card>
  );
}

function Card({
  domain,
  note,
  children,
}: {
  readonly domain: string;
  readonly note?: string;
  readonly children: ReactNode;
}) {
  return (
    <section className="report-card">
      <div className="flex flex-wrap items-baseline gap-2">
        <h2 className="text-section font-semibold tracking-tight">Domain</h2>
        <span className="min-w-0 break-all text-small text-muted-foreground">
          {registrableDomain(domain)}
          {note && ` · ${note}`}
        </span>
      </div>
      {children}
    </section>
  );
}

function Dates({ value }: { readonly value: Record_ }) {
  const { registered, expires } = value;
  return (
    <div className="mt-3 flex flex-wrap gap-x-6 gap-y-4">
      {/*
          The **date** is the figure, and the age is its caption.
          
          It was the other way round: "16 yr" large, with the date demoted to
          the grey line under it. But the two blocks sit side by side, and the
          one beside this prints a date — so the pair read as two different
          kinds of thing, and the eye had to convert one back into the other to
          compare them. Registered 2010-03-19 against expires 2031-03-19 is one
          comparison; "16 yr" against 2031-03-19 is two.
          
          The age keeps the colour band, because that is what the band is for:
          the date carries the fact, the colour carries whether it is old.
        */}
      {registered !== null && (
        <div className="min-w-0">
          <div className="text-figure font-semibold leading-none tabular-nums">
            {day(registered)}
          </div>
          <div className="mt-1 text-small text-muted-foreground">
            registered ·{" "}
            <span className={TONE_TEXT[toneOf("domain-age", months(registered))]}>
              {age(registered)}
            </span>
          </div>
        </div>
      )}
      {expires !== null && (
        <div className="min-w-0">
          <div className="text-figure font-semibold leading-none tabular-nums">{day(expires)}</div>
          <div className="mt-1 text-small text-muted-foreground">expires</div>
        </div>
      )}
    </div>
  );
}

/**
 * The card's own shape, drawn in grey.
 *
 * The heading is real: the domain and the word free are known before the
 * registry answers, and greying out what we already know says less than
 * printing it.
 *
 * The bars are sized to the text they stand in for, so nothing shifts when the
 * dates arrive: 20px for a figure at leading-none, and a 12px bar inside 3px of
 * padding for each 18px line of small text.
 */
function Placeholder({
  domain,
  note,
  children,
}: {
  readonly domain: string;
  readonly note?: string;
  readonly children?: ReactNode;
}) {
  return (
    <Card domain={domain} {...(note ? { note } : {})}>
      <div aria-hidden>
        <div className="mt-3 flex flex-wrap gap-x-6 gap-y-4">
          {[
            { figure: "w-32", caption: "w-32" },
            { figure: "w-32", caption: "w-16" },
          ].map((block) => (
            <div key={block.caption} className="min-w-0">
              <div className={`h-5 animate-pulse rounded-sm bg-muted ${block.figure}`} />
              <div className="mt-1 py-[3px]">
                <div className={`h-3 animate-pulse rounded-sm bg-muted ${block.caption}`} />
              </div>
            </div>
          ))}
        </div>
        {!children && (
          <div className="mt-4 border-t border-border pt-3">
            <div className="my-[3px] h-3 w-56 animate-pulse rounded-sm bg-muted" />
          </div>
        )}
      </div>
      {children}
    </Card>
  );
}

const day = (iso: string): string => iso.slice(0, 10);

/** Months since registration. The banding and the printed text use the same
    number rather than each computing their own. */
function months(iso: string): number {
  return Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / (30.44 * 86_400_000)));
}

/**
 * "18 yr old" or "7 mo old", to go under the registration date — the date says
 * when, and this says how long ago without the reader doing the arithmetic.
 *
 * The whole phrase is built here, including the word "old", because the first
 * month has no duration to qualify: a domain registered last week is "new", and
 * "new old" is not a phrase.
 */
function age(iso: string): string {
  const total = months(iso);
  if (total < 1) return "new";
  if (total < 24) return `${total} mo old`;
  return `${Math.floor(total / 12)} yr old`;
}

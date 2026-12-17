import { useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  LabelList,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  useChartWidth,
  XAxis,
  YAxis,
} from "recharts";
import type { Tone } from "../domain/thresholds.js";
import { compact, percent } from "../domain/traffic.js";
import { REST_FILL, REST_SWATCH, slotFill, swatchClass, TONE_COLOR } from "./palette.js";

/**
 * Chart components, all drawn by Recharts. The first versions were hand-drawn
 * SVG, and each new data shape broke another hand-placed label.
 *
 * The mark is chosen by **what the number is doing**, not by
 * what looks nice:
 *
 * | Data | What it is | Mark | Why not something else |
 * |---|---|---|---|
 * | Channel share (a fixed set of channels) | Part of a whole, **the whole closes** | Donut | It used to be an 8px stacked bar: a 0.05% segment was under one pixel and simply invisible |
 * | Visitor countries (a top few, not summing to 1) | Part of a whole, **the whole is incomplete** | Horizontal bars | A donut would imply this is everything, while the remaining countries are not listed — that is a lie |
 * | Visits by month | Up to twelve discrete months | Line | What a reader wants is the **change**; bars sit side by side and leave you to join them up in your head |
 * | Domain Rating / Spam score | A bounded 0–100 score | Meter | A bare 71 has no denominator, so a reader cannot tell whether 71 is high or low |
 *
 * The colour rules, sorted by what the colour is saying:
 *
 *  - **Identity**: only for a **fixed, closed** set — the six channels, with
 *    slots pinned by key (see CHANNEL_SLOT in palette.ts). Countries do not
 *    qualify: that is an open set whose top five change with the domain, so a
 *    categorical colour there would encode an identity that does not exist.
 *  - **Magnitude**: country bars and the trend line, on one accent colour.
 *  - **State**: the meter, banded by toneOf.
 *
 * The previous version was **monochrome plus an opacity ramp**, on the grounds
 * that the theme's own --chart-1..5 are a single hue in dark mode and fail as
 * categorical colours under colour vision deficiency. That judgement was right
 * about **that palette**, not about colour itself — and it ended up discarding
 * colour as a channel altogether. The palette here is measured instead: 3.68:1
 * minimum in light, and deltaE76 16.7 between the closest pair under dichromat
 * simulation (see style.css and palette.test.ts). The opacity ramp is gone with
 * it: its lightest step sat at 1.24:1 on white, which was never visible.
 *
 * But **identity still rests on the adjacent label**. Colour is a redundant
 * second channel: remove all of it and these charts still read.
 */

/** Shared by every chart: the panel opens often, and the report-wide
    reduced-motion rule does not reach an animation that runs in script. */
const STILL = { isAnimationActive: false } as const;
const TICK = { fill: "var(--color-muted-foreground)", fontSize: "var(--text-small)" };

/**
 * Donut — for the share across a **fixed set of channels**.
 *
 * Summing to less than 1 is fine: the shortfall becomes a named "Not
 * attributed" segment, so the ring always closes. An **open set** like
 * countries still must not use this — use BarRows.
 */
export function Donut({
  slices,
  size = 112,
  restLabel = "Not attributed",
}: {
  readonly slices: readonly {
    key: string;
    label: string;
    share: number;
    /** Colour slot. Absent means the palette ran out; see assignSlots. */
    slot?: number;
  }[];
  readonly size?: number;
  readonly restLabel?: string;
}) {
  const [active, setActive] = useState<string | null>(null);

  /*
   * The shortfall becomes **a named category**, not a hole.
   *
   * The Provider does not guarantee every channel: measured on openai.com it
   * returned three, totalling 55.6%. An unexplained gap in the ring looked like
   * a rendering fault rather than like "this part is not attributed".
   */
  const rest = 1 - slices.reduce((sum, slice) => sum + slice.share, 0);
  const shown = [
    ...slices.map((slice) => ({
      ...slice,
      // No slot means the palette ran out (past six channels). Render it in the
      // neutral grey rather than impersonating a known channel.
      fill: slice.slot === undefined ? REST_FILL : slotFill(slice.slot),
      swatch: slice.slot === undefined ? REST_SWATCH : swatchClass(slice.slot),
    })),
    // Under 0.05% is not worth a row: that much shortfall is rounding rather
    // than genuinely unattributed traffic.
    ...(rest > 0.0005
      ? [
          {
            key: "\u0000rest",
            label: restLabel,
            share: rest,
            fill: REST_FILL,
            swatch: REST_SWATCH,
          },
        ]
      : []),
  ];
  const summary = `Share of visits by channel: ${shown
    .map((slice) => `${slice.label} ${percent(slice.share)}`)
    .join(", ")}`;
  const hovered = shown.find((slice) => slice.key === active);

  return (
    <div className="channel-chart flex flex-wrap items-center gap-4">
      {/* Hover is **purely additive**: every label and percentage is in the list
          beside the ring, so the ring takes no keyboard focus of its own. */}
      <div
        className="relative shrink-0"
        style={{ width: size, height: size }}
        role="img"
        aria-label={summary}
        onPointerLeave={() => setActive(null)}
      >
        <PieChart width={size} height={size} accessibilityLayer={false}>
          <Pie
            data={shown.map(({ key, label, share, fill }) => ({
              key,
              label,
              // A 0.03% channel is under a pixel without a floor; its true share
              // is printed in the list. Not Recharts' minAngle: that widens
              // every segment, which drew a 52% channel as under half the ring.
              drawn: Math.max(share, 0.012),
              fill,
              fillOpacity: active !== null && active !== key ? 0.28 : 1,
            }))}
            dataKey="drawn"
            nameKey="label"
            innerRadius="64%"
            outerRadius="100%"
            // From 12 o'clock, clockwise: the largest channel comes first.
            startAngle={90}
            endAngle={-270}
            // Channels past the sixth share one grey, so only this line tells
            // two of them apart.
            stroke="var(--color-card)"
            strokeWidth={1.5}
            rootTabIndex={-1}
            onMouseEnter={(_, index) => setActive(shown[index]?.key ?? null)}
            {...STILL}
          />
        </PieChart>
        {/* Whichever segment you are on, its share prints in the middle, so the
            eye does not have to travel between ring and list. */}
        {hovered && (
          <span className="pointer-events-none absolute inset-0 grid place-items-center font-semibold tabular-nums">
            {percent(hovered.share)}
          </span>
        )}
      </div>

      <ul
        className="m-0 flex min-w-[180px] flex-1 list-none flex-col gap-1 p-0"
        onPointerLeave={() => setActive(null)}
      >
        {shown.map((slice) => (
          <li
            key={slice.key}
            className={`-mx-1.5 flex items-baseline gap-2.5 rounded-sm px-1.5 py-1 text-body ${
              active === slice.key ? "bg-muted" : ""
            }`}
            onPointerEnter={() => setActive(slice.key)}
          >
            <span
              aria-hidden
              className={`chart-swatch size-2 shrink-0 rounded-full ${slice.swatch}`}
            />
            {/* Never truncated: colour is the redundant channel and this label
                carries the identity. Cut it and nothing is left. */}
            <span className="min-w-0">{slice.label}</span>
            <span className="ml-auto shrink-0 tabular-nums text-muted-foreground">
              {percent(slice.share)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Horizontal bars — for an **incomplete** whole (the top five countries, with
 * more not listed).
 *
 * The scale runs to 100%, not to the largest row. Against the largest, the first
 * row is always a full bar, so 44.73% would read as everything.
 *
 * One colour throughout, **not categorical**: countries are an open set whose
 * top five change with the domain, so colour could encode no identity here.
 */
export function BarRows({
  rows,
  label,
}: {
  readonly rows: readonly { key: string; label: string; share: number }[];
  /** What the bars show, for assistive technology. */
  readonly label: string;
}) {
  const height = rows.length * 32;
  return (
    <div
      role="img"
      aria-label={`${label}: ${rows.map((row) => `${row.label} ${percent(row.share)}`).join(", ")}`}
    >
      <ResponsiveContainer width="100%" height={height} initialDimension={{ width: 356, height }}>
        <BarChart
          data={[...rows]}
          layout="vertical"
          barSize={8}
          margin={{ top: 0, right: 64, bottom: 0, left: 0 }}
          accessibilityLayer={false}
        >
          <XAxis type="number" domain={[0, 1]} hide />
          <YAxis
            type="category"
            dataKey="key"
            // Keyed by code, since two rows could share a name.
            tickFormatter={(key: string) => rows.find((row) => row.key === key)?.label ?? key}
            width="auto"
            interval={0}
            tickMargin={8}
            axisLine={false}
            tickLine={false}
            tick={{ ...TICK, fill: "var(--color-foreground)" }}
          />
          <Bar
            dataKey="share"
            fill="var(--color-accent)"
            radius={4}
            minPointSize={2}
            background={{ fill: "var(--color-border)", radius: 4 }}
            {...STILL}
          >
            <LabelList dataKey="share" content={ShareAtEdge} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** The share, in a column on the right edge, so the figures line up and never
    sit on a bar. */
function ShareAtEdge(props: {
  readonly y?: string | number | undefined;
  readonly height?: string | number | undefined;
  readonly value?: unknown;
}) {
  const width = useChartWidth();
  if (width === undefined || typeof props.value !== "number") return null;
  return (
    <text
      x={width}
      y={Number(props.y) + Number(props.height) / 2}
      textAnchor="end"
      dominantBaseline="central"
      className="fill-muted-foreground text-small tabular-nums"
    >
      {percent(props.value)}
    </text>
  );
}

/**
 * One bar on a track: a meter, or the bar under a table row. Its figure is
 * always printed beside it, so it carries no label and takes no focus.
 */
export function TrackBar({
  value,
  max,
  color = "var(--color-accent)",
  width = "100%",
  height = 6,
}: {
  readonly value: number;
  readonly max: number;
  readonly color?: string;
  readonly width?: number | "100%";
  readonly height?: number;
}) {
  return (
    // The track is the box itself: Recharts draws no background for a zero.
    <div aria-hidden className="rounded-full bg-border" style={{ width, height }}>
      <ResponsiveContainer
        width="100%"
        height={height}
        initialDimension={{ width: width === "100%" ? 120 : width, height }}
      >
        <BarChart
          data={[{ value }]}
          layout="vertical"
          barSize={height}
          margin={{ top: 0, right: 0, bottom: 0, left: 0 }}
          accessibilityLayer={false}
        >
          <XAxis type="number" domain={[0, max]} allowDataOverflow hide />
          <YAxis type="category" hide />
          <Bar
            dataKey="value"
            fill={color}
            radius={height / 2}
            // A small share still shows; zero stays empty.
            minPointSize={value > 0 ? height : 0}
            {...STILL}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

type Point = { readonly date: string; readonly visits: number };

const MONTHS_HEIGHT = 168;

/**
 * Visits by month.
 *
 * Figures used to sit beside the points. That held for three months; with
 * twelve, they ran into each other wherever the peak or the hovered month sat
 * near an end. Now a value axis carries the scale, and the exact figure for any
 * month is in the tooltip, which follows the pointer or the arrow keys.
 */
export function MonthlyVisits({ points }: { readonly points: readonly Point[] }) {
  return (
    <figure
      className="monthly-visits m-0"
      aria-label={`Monthly visits: ${points
        .map((point) => `${monthName(point.date)} ${point.visits.toLocaleString("en-US")}`)
        .join(", ")}`}
    >
      <ResponsiveContainer
        width="100%"
        height={MONTHS_HEIGHT}
        // The size until the panel is measured, so the first frame is not empty.
        initialDimension={{ width: 356, height: MONTHS_HEIGHT }}
      >
        <AreaChart data={[...points]} margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--color-border)" />
          <XAxis
            dataKey="date"
            tickFormatter={(date: string) => monthName(date)}
            // Drops months that do not fit, and always names the newest one.
            interval="preserveEnd"
            minTickGap={12}
            tickMargin={8}
            axisLine={false}
            tickLine={false}
            tick={TICK}
          />
          <YAxis
            // From zero, so the height of the area is the traffic. A site with
            // no visits still needs a scale to sit at the bottom of.
            domain={[0, points.some((point) => point.visits > 0) ? "auto" : 4]}
            tickFormatter={(value: number) => compact(value)}
            tickCount={4}
            allowDecimals={false}
            width="auto"
            axisLine={false}
            tickLine={false}
            tick={TICK}
          />
          <Tooltip
            cursor={{ stroke: "var(--color-muted-foreground)", strokeWidth: 1 }}
            isAnimationActive={false}
            content={({ active, payload }) => {
              const point = payload?.[0]?.payload as Point | undefined;
              return active && point ? <Readout point={point} /> : null;
            }}
          />
          <Area
            dataKey="visits"
            // Monotone never dips below or rises above the months it joins, so
            // the curve shows no high or low that did not happen.
            type="monotone"
            stroke="var(--color-accent)"
            strokeWidth={2}
            // Translucent, so the grid lines behind it stay readable.
            fill="var(--color-accent)"
            fillOpacity={0.12}
            dot={false}
            activeDot={{
              r: 4,
              fill: "var(--color-accent)",
              stroke: "var(--color-card)",
              strokeWidth: 2,
            }}
            {...STILL}
          />
        </AreaChart>
      </ResponsiveContainer>
    </figure>
  );
}

/** The exact figure; the axis only gives the scale. */
export function Readout({ point }: { readonly point: Point }) {
  return (
    <div className="rounded-sm border border-border bg-card px-3 py-2">
      <div className="font-semibold tabular-nums">{point.visits.toLocaleString("en-US")}</div>
      <div className="text-small text-muted-foreground">
        {monthName(point.date, { year: "numeric" })}
      </div>
    </div>
  );
}

function monthName(iso: string, options: Intl.DateTimeFormatOptions = {}): string {
  const date = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(date.getTime())
    ? iso
    : date.toLocaleString("en-US", { month: "short", timeZone: "UTC", ...options });
}

/**
 * A bounded 0–100 score.
 *
 * A bare 71 has no denominator, so a reader cannot tell whether it is high or
 * low; the meter draws the denominator. The banding is not decided here: `tone`
 * comes from toneOf in domain/thresholds.ts. The previous `risk` boolean inlined
 * the thresholds here while the question of which fields deserve a meter lived
 * in a separate table in Report.tsx — one judgement split across two places,
 * where changing one side left the other behind.
 */
export function Meter({
  value,
  label,
  valueText,
  tone = "neutral",
}: {
  readonly value: number;
  /**
   * role="meter" needs an accessible name, so this is **required**.
   * There was none before, and a screen reader announced a bare "71"; once
   * Settings shows a daily and a monthly meter side by side, two bare numbers
   * are indistinguishable.
   */
  readonly label: string;
  /**
   * The value announced to assistive technology. **Not always a percentage** —
   * Domain Rating 95 is a score out of 100, not 95% — so the caller supplies it.
   */
  readonly valueText?: string;
  readonly tone?: Tone;
}) {
  const clamped = Math.max(0, Math.min(100, value));
  return (
    <div
      className="mt-2 w-24"
      role="meter"
      aria-label={label}
      aria-valuenow={clamped}
      aria-valuemin={0}
      aria-valuemax={100}
      {...(valueText ? { "aria-valuetext": valueText } : {})}
      data-tone={tone}
    >
      <TrackBar value={clamped} max={100} color={TONE_COLOR[tone]} width={96} />
    </div>
  );
}

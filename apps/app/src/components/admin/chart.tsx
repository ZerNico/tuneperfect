import { areaY, defineChart, lineY, ruleX, text } from "@tanstack/charts";
import { crosshair } from "@tanstack/charts/crosshair";
import { d3Curve } from "@tanstack/charts/d3/shape";
import { mountChart } from "@tanstack/charts/dom";
import { decorative } from "@tanstack/charts/mark/decorative";
import { scaleLinear } from "@tanstack/charts/scales/linear";
import { scaleUtc } from "@tanstack/charts/scales/time";
import { tooltip } from "@tanstack/charts/tooltip";
import { curveMonotoneX } from "d3-shape";
import { createEffect, createUniqueId, onCleanup } from "solid-js";

import { labelled, type Point, scaleFor } from "~/lib/chart-data";

type Options = Parameters<typeof mountChart>[1];

const LINE = "var(--color-cyan-400)";
const curve = d3Curve(curveMonotoneX);
const fade = (opacity: number) => [
  {
    id: "fade",
    x1: 0,
    x2: 0,
    y1: 0,
    y2: 1,
    stops: [
      { offset: 0, color: LINE, opacity },
      { offset: 1, color: LINE, opacity: 0 },
    ],
  },
];

/** TanStack Charts' Solid adapter needs Solid 1, so this mounts a chart through its DOM host. */
function Chart(props: { options: Options; class?: string }) {
  let element!: HTMLDivElement;
  let host: ReturnType<typeof mountChart> | undefined;
  // Fades are looked up by id in the whole document, so each chart needs its own.
  const idPrefix = createUniqueId();
  createEffect(
    () => props.options,
    (options) => {
      const own = { ...options, idPrefix } as Options;
      if (host) host.update(own);
      else host = mountChart(element, own);
    },
  );
  onCleanup(() => host?.destroy());
  return <div ref={element} class={props.class} />;
}

interface TrendChartProps {
  points: Point[];
  releases: { version: string; date: Date }[];
  label: string;
  formatDate: (date: Date) => string;
  describe: (point: Point) => string;
  height: number;
  labels: number;
}

/** This period as a line, the one before dotted behind it, and a mark for every release. */
export function TrendChart(props: TrendChartProps) {
  const options = (): Options => {
    const { points, label, height, formatDate, describe } = props;
    const { step, top } = scaleFor(Math.max(...points.flatMap((point) => [point.now, point.before])));
    const [first, last] = [points[0]!.date, points.at(-1)!.date];
    // Written out here: the chart asks for them later, when a change of language would go unnoticed.
    const labels = new Map(labelled(points, props.labels).map((date) => [date.getTime(), formatDate(date)]));
    // The last ones would run out of the chart to the right.
    const late = new Date(first.getTime() + (last.getTime() - first.getTime()) * 0.88);

    // Two releases in a row or on one day: only the newer one has room for its name. They come oldest first.
    const room = (last.getTime() - first.getTime()) * (props.labels > 4 ? 0.06 : 0.16);
    const named = props.releases.filter(
      ({ date }, index) =>
        !props.releases.slice(index + 1).some((newer) => {
          // Written to the right and to the left of their lines, two names share the space between them.
          const facing = date <= late && newer.date > late;
          return +newer.date - +date < (facing ? 2 * room : room);
        }),
    );

    return {
      height,
      ariaLabel: label,
      definition: defineChart({
        marks: [
          decorative(areaY(points, { x: "date", y1: 0, y2: "now", fill: "url(#fade)", fillOpacity: 1, curve })),
          decorative(
            lineY(points, {
              id: "before",
              x: "date",
              y: "before",
              stroke: "rgb(255 255 255 / 0.42)",
              strokeWidth: 1.5,
              strokeDasharray: "2 5",
              curve,
            }),
          ),
          decorative(ruleX(props.releases, { x: "date", stroke: "white", strokeOpacity: 0.22, strokeWidth: 1 })),
          decorative(
            text(named, {
              x: "date",
              y: () => top,
              text: "version",
              fill: "rgb(255 255 255 / 0.7)",
              fontSize: 12,
              fontWeight: 700,
              anchor: ({ date }) => (date > late ? "end" : "start"),
              dx: ({ date }) => (date > late ? -6 : 6),
              dy: -10,
            }),
          ),
          lineY(points, { id: "now", x: "date", y: "now", stroke: LINE, strokeWidth: 2.5, curve }),
          crosshair({ x: { stroke: "white", strokeOpacity: 0.35, strokeWidth: 1 }, y: false }),
        ],
        scales: {
          x: {
            scale: scaleUtc().domain([first, last]),
            axis: {
              line: false,
              ticks: {
                values: [...labels.keys()].map((time) => new Date(time)),
                size: 0,
                padding: 10,
                format: (date: Date) => labels.get(date.getTime()) ?? "",
              },
              tickLabels: { fontSize: 12, anchor: ({ value }) => (+value === +first ? "start" : "middle") },
            },
          },
          y: {
            scale: scaleLinear().domain([0, top]),
            grid: { strokeOpacity: 0.07 },
            axis: {
              line: false,
              ticks: {
                values: Array.from({ length: top / step }, (_, index) => (index + 1) * step),
                size: 0,
                padding: 10,
              },
              tickLabels: { fontSize: 12 },
            },
          },
        },
        margin: { top: 30, right: 12 },
        gradients: fade(0.3),
        theme: { foreground: "white", muted: "rgb(255 255 255 / 0.55)", grid: "white" },
        focus: "nearest-x",
        maxFocusDistance: Number.POSITIVE_INFINITY,
        focusRing: { radius: 4.5, strokeWidth: 2.5, fill: "var(--color-slate-900)" },
        tooltip: { use: tooltip, format: ({ datum }) => describe(datum as Point) },
      }),
    } as Options;
  };

  return <Chart options={options()} class="chart" />;
}

/** Just the shape of a number over time, next to the number itself. */
export function Sparkline(props: { values: number[]; label: string }) {
  const options = (): Options => {
    const points = props.values.map((value, index) => ({ index, value }));
    const [low, high] = [Math.min(...props.values), Math.max(...props.values)];
    const floor = low - (high - low) * 0.15;
    return {
      height: 36,
      ariaLabel: props.label,
      tabIndex: -1,
      keyboard: false,
      definition: defineChart({
        marks: [
          decorative(areaY(points, { x: "index", y1: floor, y2: "value", fill: "url(#fade)", fillOpacity: 1, curve })),
          decorative(lineY(points, { x: "index", y: "value", stroke: LINE, strokeWidth: 1.75, curve })),
        ],
        scales: {
          x: { scale: scaleLinear().domain([0, Math.max(1, points.length - 1)]) },
          y: { scale: scaleLinear().domain([floor, high === low ? low + 1 : high]) },
        },
        guides: false,
        margin: { top: 3, right: 0, bottom: 0, left: 0 },
        gradients: fade(0.25),
      }),
    } as Options;
  };

  return <Chart options={options()} class="pointer-events-none h-9" />;
}

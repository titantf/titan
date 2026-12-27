/** Pure helpers for `LineChart` (unit-tested; no React). */

import { formatNumberFull } from "@/lib/format";
import { zonedFormat } from "@/lib/zone";

export interface ChartGeometry {
	/** SVG path of the filled area under the line. */
	area: string;
	/** SVG path of the line. */
	line: string;
	/** Horizontal distance between points (0 with a single point). */
	step: number;
	/** x of point `i` (a single point spans the full width). */
	x: (i: number) => number;
}

/**
 * Geometry of a line chart in a `width` × `height` viewBox. One point is
 * drawn as a full-width horizontal line (a lone `M` has nothing to stroke and
 * the area would have zero width). The y scale has a floor of 1 so an all-zero
 * series sits on the baseline.
 */
export function chartGeometry(
	values: number[],
	{
		height,
		padX,
		padY,
		width,
	}: { height: number; padX: number; padY: number; width: number }
): ChartGeometry {
	const max = Math.max(1, ...values);
	const y = (v: number) => padY + (1 - v / max) * (height - padY * 2);
	const step = values.length > 1 ? (width - padX * 2) / (values.length - 1) : 0;
	const x = (i: number) => padX + i * step;
	const coords: [number, number][] =
		values.length === 1
			? [
					[padX, y(values[0] ?? 0)],
					[width - padX, y(values[0] ?? 0)],
				]
			: values.map((v, i) => [x(i), y(v)]);
	const line = coords
		.map(
			([px, py], i) => `${i === 0 ? "M" : "L"}${px.toFixed(1)},${py.toFixed(1)}`
		)
		.join(" ");
	const first = coords[0]?.[0] ?? padX;
	const last = coords.at(-1)?.[0] ?? padX;
	const area = coords.length
		? `${line} L${last.toFixed(1)},${height} L${first.toFixed(1)},${height} Z`
		: "";
	return { area, line, step, x };
}

/** "peak 0 players" / "peak 1 player" / "peak 12 players" — the real peak. */
export function peakLabel(values: number[], unit: string): string {
	const peak = Math.max(0, ...values);
	return `peak ${formatNumberFull(peak)} ${pluralUnit(peak, unit)}`;
}

/** Singular unit for exactly 1 ("players" → "player"). */
export function pluralUnit(count: number, unit: string): string {
	return count === 1 && unit.endsWith("s") ? unit.slice(0, -1) : unit;
}

const UTC_TIME = new Intl.DateTimeFormat("en-GB", {
	hour: "2-digit",
	minute: "2-digit",
	timeZone: "UTC",
});
const VIEWER_TIME = zonedFormat(undefined, {
	hour: "2-digit",
	minute: "2-digit",
});

/**
 * Hour:minute chart label. Before hydration (`local = false`) it is the same
 * on the server and in the browser (explicit locale + UTC, so no #418 text
 * mismatch); after mount the browser's locale and the viewer's time zone
 * (the one from Settings) are used.
 */
export function chartTimeLabel(date: string | number | Date, local: boolean) {
	const d = new Date(date);
	return local ? VIEWER_TIME.format(d) : `${UTC_TIME.format(d)} UTC`;
}

"use client";

import { cn } from "@hype/ui/lib/utils";
import { useEffect, useId, useMemo, useRef, useState } from "react";

import {
	Tf2Bulb,
	Tf2LightDefs,
	Tf2Wire,
	tf2Tone,
} from "@/components/holiday/tf2-lights";
import { useSeasonDecor } from "@/hooks/use-seasonal-theme";

// The SVG straddles an edge of its `relative` parent: snow piles up above
// EDGE and lights hang below it (portfolio-dex seasonal-separator).
const HEIGHT = 72;
const EDGE = 26;
// Bulb glass width: socket to tip stays within the old 13px drop.
const BULB = 3.3;
// Festivizer bulbs stand off the wire at alternating angles.
const SPLAY = 12;
// Narrow strings (phones) draw the same lights smaller, down to this scale,
// so the bulbs stay whole instead of being dropped; full size from FULL_AT.
const MIN_SCALE = 0.72;
const FULL_AT = 1000;
// With `pageTop` the string drops this much from a plain top edge, so the
// wire (EDGE - 4 down the SVG) rests 4px inside the window.
const PAGE_TOP_WIRE = 8;

// Deterministic noise, so shapes do not jump between renders.
const rand = (i: number, salt = 0) => {
	const x = Math.sin(i * 127.1 + salt * 311.7) * 43_758.5453;
	return x - Math.floor(x);
};

/** A wire that dips between pegs. */
function sagString(width: number, spacing: number, sag: number, y: number) {
	const pegs = Math.ceil(width / spacing) + 1;
	let d = `M 0 ${y}`;
	for (let i = 0; i < pegs; i += 1) {
		const x0 = i * spacing;
		d += ` Q ${x0 + spacing / 2} ${y + sag * 2} ${x0 + spacing} ${y}`;
	}
	return d;
}

/** Points spread along each sagging span, for the bulbs. */
function alongSag(
	width: number,
	spacing: number,
	sag: number,
	perSpan: number,
	y: number
) {
	const points: { x: number; y: number; angle: number }[] = [];
	const pegs = Math.ceil(width / spacing) + 1;
	for (let i = 0; i < pegs; i += 1) {
		for (let j = 1; j <= perSpan; j += 1) {
			const t = j / (perSpan + 1);
			const slope = 2 * (1 - 2 * t) * sag * 2;
			points.push({
				angle: (Math.atan2(slope, spacing) * 180) / Math.PI,
				x: i * spacing + t * spacing,
				y: y + 2 * (1 - t) * t * sag * 2,
			});
		}
	}
	return points;
}

function Drift({ width }: { width: number }) {
	const step = 46;
	const tops: { x: number; y: number }[] = [];
	for (let x = -step; x <= width + step * 2; x += step) {
		tops.push({ x, y: EDGE - 3 - rand(x, 1) * 6 });
	}
	const first = tops[0] ?? { x: 0, y: EDGE };
	let snow = `M ${first.x} ${EDGE + 3} L ${first.x} ${first.y}`;
	for (let i = 1; i < tops.length - 1; i += 1) {
		const a = tops[i] as { x: number; y: number };
		const b = tops[i + 1] as { x: number; y: number };
		snow += ` Q ${a.x} ${a.y} ${(a.x + b.x) / 2} ${(a.y + b.y) / 2}`;
	}
	snow += ` L ${width + step * 2} ${EDGE + 3} Z`;

	const icicles: string[] = [];
	for (let x = 20; x < width; x += 26) {
		if (rand(x, 11) < 0.55) {
			continue;
		}
		const len = 4 + rand(x, 12) * 9;
		const w = 2 + rand(x, 13) * 2;
		icicles.push(
			`M ${x - w} ${EDGE + 2} L ${x + w} ${EDGE + 2} L ${x} ${EDGE + 2 + len} Z`
		);
	}
	return (
		<>
			<path d={snow} fill="var(--season-snow-cap)" />
			<path d={icicles.join(" ")} fill="var(--season-icicle)" />
		</>
	);
}

/** How much a string `width` px wide shrinks its bulbs and spacing. */
export function lightsScale(width: number): number {
	return Math.min(1, Math.max(MIN_SCALE, width / FULL_AT));
}

/**
 * A string of TF2 Festivizer lights (holiday/tf2-lights.tsx). On a narrow
 * string the bulbs, the wire and the gaps between bulbs shrink together
 * (`lightsScale`), so a phone shows the same wire and hanging bulbs as a
 * desktop, smaller; the sag stays, so the wire still shows its swags.
 */
function Lights({ width, y }: { width: number; y: number }) {
	const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
	const scale = lightsScale(width);
	const spacing = 110 * scale;
	const sag = 7;
	const bulbs = alongSag(width, spacing, sag, 3, y);
	return (
		<>
			<Tf2LightDefs id={id} />
			<Tf2Wire d={sagString(width, spacing, sag, y)} width={1.3 * scale} />
			{bulbs.map((b, i) => (
				<Tf2Bulb
					angle={b.angle + (i % 2 ? SPLAY : -SPLAY)}
					id={id}
					key={b.x}
					size={BULB * scale}
					tone={tf2Tone(i)}
					x={b.x}
					y={b.y}
				/>
			))}
		</>
	);
}

/**
 * Christmas trim along an edge of the nearest `relative` parent. `edge`
 * picks the edge, `drift` piles snow above it, `lights` hangs a string of
 * bulbs below it. Hidden on small screens by default, as in portfolio-dex.
 * `pageTop` is for a page's first block: the string climbs over the
 * layout's `--page-top` gap and hangs from the very top of the window, while
 * the page's words keep their gap.
 */
export function SeasonalSeparator({
	edge = "bottom",
	drift = true,
	lights = true,
	pageTop = false,
	className = "hidden lg:block",
}: {
	edge?: "top" | "bottom";
	drift?: boolean;
	lights?: boolean;
	pageTop?: boolean;
	className?: string;
}) {
	const season = useSeasonDecor();
	const ref = useRef<HTMLDivElement>(null);
	const [width, setWidth] = useState(0);
	const active = season === "christmas";

	useEffect(() => {
		const el = ref.current;
		if (!(active && el)) {
			return;
		}
		const observer = new ResizeObserver(([entry]) => {
			if (entry) {
				setWidth(Math.round(entry.contentRect.width));
			}
		});
		observer.observe(el);
		return () => observer.disconnect();
	}, [active]);

	const scene = useMemo(
		() =>
			width > 0 ? (
				<>
					{drift ? <Drift width={width} /> : null}
					{lights ? (
						// On a drift the wire rests on the snow; alone it hangs from
						// just above the edge, so the bulbs stay short.
						<Lights width={width} y={drift ? EDGE + 3 : EDGE - 4} />
					) : null}
				</>
			) : null,
		[width, drift, lights]
	);

	if (!active) {
		return null;
	}
	return (
		<div
			aria-hidden="true"
			className={cn("pointer-events-none absolute inset-x-0 z-20", className)}
			data-season-decor=""
			ref={ref}
			style={
				edge === "bottom"
					? { bottom: -(HEIGHT - EDGE), height: HEIGHT }
					: {
							height: HEIGHT,
							// At the window top the wire rests 4px in, so its swags show.
							top: pageTop
								? `calc(${PAGE_TOP_WIRE - EDGE}px - var(--page-top, 0px))`
								: -EDGE,
						}
			}
		>
			{scene ? (
				<svg
					aria-hidden="true"
					className="overflow-visible"
					height={HEIGHT}
					viewBox={`0 0 ${width} ${HEIGHT}`}
					width={width}
					xmlns="http://www.w3.org/2000/svg"
				>
					{scene}
				</svg>
			) : null}
		</div>
	);
}

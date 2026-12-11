"use client";

import { cn } from "@hype/ui/lib/utils";
import { useEffect, useId, useMemo, useRef, useState } from "react";

import { Tf2Bulb, Tf2LightDefs, Tf2Wire, tf2Tone } from "./tf2-lights";

/*
 * Christmas trim for an edge: a rolling snowdrift, a few icicles and a string
 * of lights in the design of the TF2 Festivizer (tf2-lights.tsx). Ported from
 * the Christmas scene of Jia Wei's portfolio (portfolio-dex:
 * components/seasonal-separator.tsx), recoloured for titan.tf.
 *
 * Hidden by CSS unless <html> has `data-season="christmas"` (holiday.css).
 * The bulbs twinkle only with motion allowed and outside the Quiet look.
 */

const HEIGHT = 72;
const EDGE = 26;

// Deterministic noise so the drift keeps its shape between renders
const rand = (i: number, salt = 0) => {
	const x = Math.sin(i * 127.1 + salt * 311.7) * 43_758.5453;
	return x - Math.floor(x);
};

function sagString(width: number, spacing: number, sag: number, y: number) {
	const pegs = Math.ceil(width / spacing) + 1;
	let d = `M 0 ${y}`;
	for (let i = 0; i < pegs; i += 1) {
		const x0 = i * spacing;
		d += ` Q ${x0 + spacing / 2} ${y + sag * 2} ${x0 + spacing} ${y}`;
	}
	return d;
}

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

function ChristmasTrim({ width }: { width: number }) {
	const id = useId().replace(/[^a-zA-Z0-9_-]/gu, "");
	const step = 46;
	const tops: { x: number; y: number }[] = [];
	for (let x = -step; x <= width + step * 2; x += step) {
		tops.push({ x, y: EDGE - 3 - rand(x, 1) * 6 });
	}
	let snow = `M ${tops[0]?.x ?? 0} ${EDGE + 3} L ${tops[0]?.x ?? 0} ${tops[0]?.y ?? EDGE}`;
	for (let i = 1; i < tops.length - 1; i += 1) {
		const a = tops[i];
		const b = tops[i + 1];
		if (!(a && b)) {
			continue;
		}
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

	const spacing = 110;
	const wire = sagString(width, spacing, 9, EDGE + 3);
	const bulbs = alongSag(width, spacing, 9, 3, EDGE + 3);

	return (
		<>
			<Tf2LightDefs id={id} />
			<path
				className="xmas-trim__shade"
				d={snow}
				transform="translate(0 1.5)"
			/>
			<path className="xmas-trim__snow" d={snow} />
			<path className="xmas-trim__ice" d={icicles.join(" ")} />
			<Tf2Wire d={wire} width={1.4} />
			{bulbs.map((b, i) => (
				<Tf2Bulb
					angle={b.angle + (i % 2 ? 12 : -12)}
					id={id}
					key={b.x}
					size={3.8}
					tone={tf2Tone(i)}
					x={b.x}
					y={b.y}
				/>
			))}
		</>
	);
}

/**
 * Christmas trim straddling an edge of the nearest `relative` parent.
 * `edge="top"` hangs it from the top of a block (lights hang into it);
 * `edge="bottom"` rests it on the bottom edge, lights hanging below.
 */
export function SeasonalSeparator({
	edge = "top",
	className,
}: {
	edge?: "top" | "bottom";
	className?: string;
}) {
	const ref = useRef<HTMLDivElement>(null);
	const [width, setWidth] = useState(0);

	useEffect(() => {
		const el = ref.current;
		if (!el || typeof ResizeObserver === "undefined") {
			return;
		}
		const observer = new ResizeObserver(([entry]) => {
			if (entry) {
				setWidth(Math.round(entry.contentRect.width));
			}
		});
		observer.observe(el);
		return () => observer.disconnect();
	}, []);

	const content = useMemo(
		() => (width > 0 ? <ChristmasTrim width={width} /> : null),
		[width]
	);

	return (
		<div
			aria-hidden="true"
			className={cn(
				"xmas-only xmas-trim pointer-events-none absolute inset-x-0 z-20",
				className
			)}
			ref={ref}
			style={
				edge === "bottom"
					? { bottom: -(HEIGHT - EDGE), height: HEIGHT }
					: { height: HEIGHT, top: -EDGE }
			}
		>
			{content ? (
				<svg
					aria-hidden="true"
					// Clipped to its own box, so the drift never widens a phone page
					className="block overflow-hidden"
					height={HEIGHT}
					viewBox={`0 0 ${width} ${HEIGHT}`}
					width={width}
					xmlns="http://www.w3.org/2000/svg"
				>
					{content}
				</svg>
			) : null}
		</div>
	);
}

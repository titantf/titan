"use client";

// From beUI's Crash with the paper plane (https://beui.dev/casino/crash/plane),
// MIT licence: ./LICENSE. Only its drawing: beUI's own game, buttons and
// result ticket are not here, because the server plays the round. Changed for
// titan: the site's colours, a box of any size, dots where other players got
// out, and a page that opens after the crash does not play it again.

import { cn } from "@hype/ui/lib/utils";
import { MotionConfig } from "motion/react";
import { useCallback, useId, useState } from "react";

import {
	Axes,
	CashOutMark,
	MissedPath,
	OtherMarks,
	Plane,
	SpeedField,
	TargetLine,
} from "./crash-graph-parts";
import {
	type Box,
	curvePath,
	growthAt,
	leanAt,
	scaleAt,
	secondsTo,
} from "./crash-scale";

export interface CrashGraphProps {
	/** Where the viewer got out (2.31 is 2.31x), or null. */
	cashed: number | null;
	crashed: boolean;
	/** Where other players got out. */
	others: readonly number[];
	/** How fast the multiplier grows: the logarithm of its growth a second. */
	rate: number;
	/** Each round has its own plane. */
	round: number;
	/** Since the takeoff; 0 is a plane on the ground. */
	seconds: number;
	/** No tumbling, no parachute, no scenery. */
	still: boolean;
	/** Where the viewer gets out by itself, while that is ahead. */
	target: number | null;
}

/** The colour of the plane: red for a loss, quiet once the viewer is out. */
function planeColour(lost: boolean, out: boolean): string {
	if (lost) {
		return "text-destructive";
	}
	return out ? "text-muted-foreground" : "text-brand-text";
}

function Drawing({
	box,
	cashed,
	crashed,
	others,
	rate,
	round,
	seconds,
	still,
	target,
}: CrashGraphProps & { box: Box }) {
	const id = `crash-${useId().replaceAll(":", "")}`;
	// What had happened before the page opened is drawn, but not played again.
	const [oldCrash] = useState(crashed ? round : null);
	const [oldCashOut] = useState(cashed === null ? null : round);

	const scale = scaleAt(box, rate, seconds);
	const cashedAt = cashed === null ? null : secondsTo(rate, cashed);
	const flown = cashedAt === null ? seconds : Math.min(seconds, cashedAt);
	const line = curvePath(scale, 0, flown);
	const lost = crashed && cashed === null;
	const flying = seconds > 0 && !crashed;
	return (
		<svg
			aria-hidden="true"
			className="absolute inset-0 size-full"
			viewBox={`0 0 ${box.width} ${box.height}`}
		>
			<defs>
				<linearGradient id={`${id}-fill`} x1="0" x2="0" y1="0" y2="1">
					<stop offset="0" stopColor="currentColor" stopOpacity={0.28} />
					<stop offset="1" stopColor="currentColor" stopOpacity={0} />
				</linearGradient>
				{/* Lines fade in from the left and leave the readout's corner clear. */}
				<linearGradient id={`${id}-fade`} x1="0" x2="1" y1="0" y2="0">
					<stop offset="0.2" stopColor="white" stopOpacity={0} />
					<stop offset="0.6" stopColor="white" stopOpacity={1} />
				</linearGradient>
				<mask
					height={box.height}
					id={`${id}-grid`}
					maskUnits="userSpaceOnUse"
					width={box.width}
					x={0}
					y={0}
				>
					<rect
						fill={`url(#${id}-fade)`}
						height={box.height}
						width={box.width}
					/>
				</mask>
			</defs>
			{still ? null : <SpeedField box={box} seconds={seconds} shown={flying} />}
			<Axes box={box} mask={`url(#${id}-grid)`} scale={scale} />
			<TargetLine
				box={box}
				mask={`url(#${id}-grid)`}
				scale={scale}
				target={target}
			/>
			<g
				className={cn(
					"transition-colors duration-150",
					lost ? "text-destructive" : "text-brand-text"
				)}
			>
				<path
					d={`${line}L${scale.x(flown).toFixed(2)},${scale.base}L${scale.x(0)},${scale.base}Z`}
					fill={`url(#${id}-fill)`}
				/>
				<path
					d={line}
					fill="none"
					stroke="currentColor"
					strokeLinecap="round"
					strokeLinejoin="round"
					strokeWidth={3}
				/>
			</g>
			<MissedPath
				d={
					flying && cashedAt !== null && seconds > cashedAt
						? curvePath(scale, cashedAt, seconds)
						: null
				}
			/>
			<OtherMarks marks={others} scale={scale} />
			{cashed === null || cashedAt === null ? null : (
				<CashOutMark
					calm={still || oldCashOut === round}
					key={`out-${round}`}
					x={scale.x(cashedAt)}
					y={scale.y(cashed)}
				/>
			)}
			<Plane
				calm={still || oldCrash === round}
				className={planeColour(lost, cashed !== null)}
				crashed={crashed}
				key={`plane-${round}`}
				lean={leanAt(box, scale, seconds, still || crashed)}
				x={scale.x(seconds)}
				y={scale.y(growthAt(rate, seconds))}
			/>
		</svg>
	);
}

/** Fills its parent, which has a size and `relative`. */
export function CrashGraph(props: CrashGraphProps) {
	const [box, setBox] = useState<Box | null>(null);
	const measure = useCallback((node: HTMLDivElement | null) => {
		if (!node) {
			return;
		}
		const observer = new ResizeObserver(() => {
			const { clientHeight: height, clientWidth: width } = node;
			if (height > 0 && width > 0) {
				setBox({ height, width });
			}
		});
		observer.observe(node);
		return () => observer.disconnect();
	}, []);
	return (
		<div className="absolute inset-0" ref={measure}>
			<MotionConfig reducedMotion={props.still ? "always" : "never"}>
				{box ? <Drawing {...props} box={box} /> : null}
			</MotionConfig>
		</div>
	);
}

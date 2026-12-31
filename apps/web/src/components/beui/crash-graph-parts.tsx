"use client";

// From beUI's Crash with the paper plane (https://beui.dev/casino/crash/plane),
// MIT licence: ./LICENSE. The pieces of ./crash-graph.tsx.

import { cn } from "@hype/ui/lib/utils";
import { AnimatePresence, motion, type Transition } from "motion/react";

import {
	type Box,
	multiplierTicks,
	PAD,
	type Scale,
	secondsTo,
	secondTicks,
	travelAt,
	wrap,
} from "./crash-scale";
import { EASE_IN, EASE_IN_OUT, EASE_OUT } from "./ease";
import { EXIT, formatShort, SWAP } from "./game-parts";

const LABEL = "fill-current text-[11px] tabular-nums";
const FADE: Transition = { duration: 0.15, ease: EASE_OUT };
const BURST: Transition = { duration: 0.45, ease: EASE_OUT };
/** The crashed plane drops out of the sky, faster and faster. */
const TUMBLE: Transition = {
	duration: 0.6,
	ease: EASE_IN,
	opacity: { duration: 0.6, times: [0, 0.6, 1] },
};
/** Once a round, so it may take its time. */
const CHUTE: Transition = {
	opacity: { duration: 2.2, times: [0, 0.08, 0.7, 1] },
	rotate: { duration: 2.2, ease: EASE_IN_OUT },
	y: { duration: 2.2, ease: EASE_OUT },
};

/**
 * Paper shreds thrown out by the crash and pulled down a little. Fixed, so
 * every crash has the same shape.
 */
const SHREDS = Array.from({ length: 7 }, (_, id) => {
	const angle = ((-160 + id * 50 + (id % 2) * 14) * Math.PI) / 180;
	const reach = 20 + (id % 3) * 8;
	return {
		id,
		spin: (id % 2 ? 1 : -1) * (140 + id * 30),
		x: Math.cos(angle) * reach,
		y: Math.sin(angle) * reach + 12,
	};
});

/** Points of the scenery, scattered by fixed strides; shares of the box. */
const FAR = Array.from({ length: 22 }, (_, id) => ({
	id,
	x: (id * 0.2433) % 1,
	y: (id * 0.2275) % 1,
}));
const NEAR = Array.from({ length: 9 }, (_, id) => ({
	id,
	x: (id * 0.3798) % 1,
	y: 0.04 + ((id * 0.3021) % 0.92),
}));

/** Dots far away and streaks nearby stream past while the plane flies. */
export function SpeedField({
	box,
	seconds,
	shown,
}: {
	box: Box;
	seconds: number;
	shown: boolean;
}) {
	const travel = travelAt(seconds);
	const streak = 4 + Math.min(14, (30 + 18 * Math.min(seconds, 20)) * 0.035);
	const height = box.height - PAD.top - PAD.bottom;
	return (
		<g
			className={cn(
				"transition-opacity duration-200",
				shown ? "opacity-100" : "opacity-0"
			)}
		>
			{FAR.map(({ id, x, y }) => (
				<circle
					className="fill-foreground/20"
					cx={wrap(x * box.width - travel * 0.35, box.width)}
					cy={PAD.top + y * height}
					key={id}
					r={1}
				/>
			))}
			{NEAR.map(({ id, x, y }) => {
				const from = wrap(x * box.width - travel, box.width);
				return (
					<line
						className="stroke-foreground/15"
						key={id}
						strokeLinecap="round"
						strokeWidth={1.5}
						x1={from}
						x2={from + streak}
						y1={PAD.top + y * height}
						y2={PAD.top + y * height}
					/>
				);
			})}
		</g>
	);
}

/** The multipliers on the right and the seconds below. */
export function Axes({
	box,
	mask,
	scale,
}: {
	box: Box;
	mask: string;
	scale: Scale;
}) {
	return (
		<g className="text-muted-foreground">
			<AnimatePresence initial={false}>
				{multiplierTicks(scale).map((value) => (
					<motion.g
						animate={{ opacity: 1 }}
						exit={{ opacity: 0, transition: EXIT }}
						initial={{ opacity: 0 }}
						key={`y${value}`}
						transition={FADE}
					>
						<line
							className={
								value === 1 ? "stroke-foreground/20" : "stroke-foreground/10"
							}
							mask={value === 1 ? undefined : mask}
							x1={PAD.left}
							x2={box.width - PAD.right}
							y1={scale.y(value)}
							y2={scale.y(value)}
						/>
						<text
							className={LABEL}
							dy="0.32em"
							textAnchor="end"
							x={box.width - 10}
							y={scale.y(value)}
						>
							{formatShort(value)}
						</text>
					</motion.g>
				))}
				{secondTicks(scale).map((value) => (
					// Motion reads `x` as a movement, so it sits on a plain text.
					<motion.g
						animate={{ opacity: 1 }}
						exit={{ opacity: 0, transition: EXIT }}
						initial={{ opacity: 0 }}
						key={`x${value}`}
						transition={FADE}
					>
						<text
							className={LABEL}
							textAnchor="middle"
							x={scale.x(value)}
							y={box.height - 9}
						>
							{value} s
						</text>
					</motion.g>
				))}
			</AnimatePresence>
		</g>
	);
}

/** The automatic cash-out ahead of the plane; an arrow while it is higher up. */
export function TargetLine({
	box,
	mask,
	scale,
	target,
}: {
	box: Box;
	mask: string;
	scale: Scale;
	target: number | null;
}) {
	const above = target !== null && target > scale.yMax;
	const y = above || target === null ? PAD.top : scale.y(target);
	return (
		<AnimatePresence>
			{target === null ? null : (
				<motion.g
					animate={{ opacity: 1 }}
					className="text-brand-text"
					exit={{ opacity: 0, transition: EXIT }}
					initial={{ opacity: 0 }}
					key="target"
					transition={FADE}
				>
					{above ? null : (
						<line
							mask={mask}
							opacity={0.75}
							stroke="currentColor"
							strokeDasharray="5 4"
							strokeWidth={1.5}
							x1={PAD.left}
							x2={box.width - PAD.right}
							y1={y}
							y2={y}
						/>
					)}
					<text
						className={cn(LABEL, "font-medium")}
						textAnchor="end"
						x={box.width - PAD.right - 4}
						y={above ? PAD.top - 6 : y - 6}
					>
						{`Auto ${formatShort(target)}${above ? " ↑" : ""}`}
					</text>
				</motion.g>
			)}
		</AnimatePresence>
	);
}

/** The flight goes on after the viewer got out: what they left behind. */
export function MissedPath({ d }: { d: string | null }) {
	return (
		<AnimatePresence>
			{d === null ? null : (
				<motion.path
					animate={{ opacity: 1 }}
					className="stroke-muted-foreground/60"
					d={d}
					exit={{ opacity: 0, transition: EXIT }}
					fill="none"
					initial={{ opacity: 0 }}
					key="missed"
					strokeDasharray="4 5"
					strokeLinecap="round"
					strokeWidth={2}
					transition={FADE}
				/>
			)}
		</AnimatePresence>
	);
}

/** Small dots on the curve where other players got out. */
export function OtherMarks({
	marks,
	scale,
}: {
	marks: readonly number[];
	scale: Scale;
}) {
	return (
		<AnimatePresence initial={false}>
			{marks.map((multiplier) => (
				<motion.g
					animate={{ opacity: 1 }}
					exit={{ opacity: 0, transition: EXIT }}
					initial={{ opacity: 0 }}
					key={multiplier}
					transition={FADE}
				>
					<circle
						className="fill-success stroke-card"
						cx={scale.x(secondsTo(scale.rate, multiplier))}
						cy={scale.y(multiplier)}
						r={3.5}
						strokeWidth={1.5}
					/>
				</motion.g>
			))}
		</AnimatePresence>
	);
}

/** A scalloped canopy, three lines and the player. */
function Parachute() {
	return (
		<g className="text-brand-text">
			<path
				d="M-9,0Q-9,-11 0,-11Q9,-11 9,0Q6,-3 3,0Q0,-3 -3,0Q-6,-3 -9,0Z"
				fill="currentColor"
			/>
			<path
				d="M-9,0L0,10M0,0L0,10M9,0L0,10"
				fill="none"
				opacity={0.6}
				stroke="currentColor"
				strokeWidth={0.75}
			/>
			<circle cy={11.5} fill="currentColor" r={2} />
		</g>
	);
}

/** Where the viewer got out; a parachute opens there and drifts down. */
export function CashOutMark({
	calm,
	x,
	y,
}: {
	/** Only the ring. */
	calm: boolean;
	x: number;
	y: number;
}) {
	return (
		<g transform={`translate(${x.toFixed(2)},${y.toFixed(2)})`}>
			{calm ? null : (
				<motion.g
					animate={{
						opacity: [0, 1, 1, 0],
						rotate: [-12, 9, -6, 4, 0],
						y: 40,
					}}
					initial={{ opacity: 0, rotate: -12, y: 2 }}
					// Swings from the canopy, not round its middle.
					style={{ transformBox: "fill-box", transformOrigin: "50% 0%" }}
					transition={CHUTE}
				>
					<motion.g
						animate={{ scale: 1 }}
						initial={{ scale: 0.6 }}
						transition={SWAP}
					>
						<Parachute />
					</motion.g>
				</motion.g>
			)}
			<motion.circle
				animate={{ opacity: 1, scale: 1 }}
				className="fill-card stroke-brand-text"
				initial={calm ? false : { opacity: 0, scale: 0.25 }}
				r={4.5}
				strokeWidth={2.5}
				transition={SWAP}
			/>
		</g>
	);
}

function Burst() {
	return (
		<g>
			<motion.circle
				animate={{ opacity: 0, scale: 1 }}
				fill="none"
				initial={{ opacity: 0.7, scale: 5 / 28 }}
				r={28}
				stroke="currentColor"
				strokeWidth={2}
				transition={BURST}
				vectorEffect="non-scaling-stroke"
			/>
			{SHREDS.map(({ id, spin, x, y }) => (
				<motion.path
					animate={{ opacity: 0, rotate: spin, x, y }}
					d="M0,-2.5L3,2L-3,2Z"
					fill="currentColor"
					initial={{ opacity: 1, rotate: 0, x: 0, y: 0 }}
					key={id}
					transition={BURST}
				/>
			))}
		</g>
	);
}

const IN_THE_AIR = { opacity: 1, rotate: 0, scale: 1, x: 0, y: 0 };
const FALLEN = { opacity: [1, 1, 0], rotate: 150, scale: 0.75, x: 16, y: 70 };

/** A folded paper plane that falls at the crash and leaves a cross behind. */
export function Plane({
	calm,
	className,
	crashed,
	lean,
	x,
	y,
}: {
	/** At a crash the plane is just gone. */
	calm: boolean;
	className: string;
	crashed: boolean;
	lean: number;
	x: number;
	y: number;
}) {
	const gone = calm ? { opacity: 0 } : FALLEN;
	return (
		<g
			className={cn("transition-colors duration-150", className)}
			transform={`translate(${x.toFixed(2)},${y.toFixed(2)})`}
		>
			{crashed && !calm ? <Burst /> : null}
			{/* The fall is on the outside, the lean of the plane inside it. */}
			<motion.g
				animate={crashed ? gone : IN_THE_AIR}
				initial={false}
				transition={crashed && !calm ? TUMBLE : FADE}
			>
				<g transform={`rotate(${lean.toFixed(2)}) translate(0,-3)`}>
					<path d="M13,0L-4,-1L-8,6Z" fill="currentColor" opacity={0.55} />
					<path d="M13,0L-11,-9L-4,-1Z" fill="currentColor" />
					<path className="stroke-card/40" d="M13,0L-4,-1" strokeWidth={0.75} />
				</g>
			</motion.g>
			{crashed ? (
				<motion.g
					animate={{ opacity: 1, scale: 1 }}
					initial={calm ? false : { opacity: 0, scale: 0.25 }}
					transition={{ ...SWAP, delay: calm ? 0 : 0.35 }}
				>
					<circle fill="currentColor" opacity={0.15} r={7} />
					<path
						d="M-3,-3L3,3M3,-3L-3,3"
						stroke="currentColor"
						strokeLinecap="round"
						strokeWidth={2}
					/>
				</motion.g>
			) : null}
		</g>
	);
}

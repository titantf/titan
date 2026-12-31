"use client";

// From beUI (https://beui.dev), MIT licence: ./LICENSE. Changed for titan: the
// site's colours, "2.50x" instead of the multiplication sign, and no sound
// button, because the games use the site's own (core/micro/sfx-toggle).
//
// Pieces the casino games share, so each one only draws its own stage: the
// multiplier format and heat colours, the recent-rounds strip and the small
// state label above a readout.

import { cn } from "@hype/ui/lib/utils";
import { Check, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { memo, useCallback, useLayoutEffect, useRef } from "react";

import { EASE_OUT, SPRING_LAYOUT } from "./ease";

/**
 * Presses this soon after a round starts or ends are the same press repeated
 * (a double tap, a held key), not the next action (ms).
 */
export const PRESS_GUARD = 400;

/** Status lines and markers swap on a spring with no bounce. */
export const SWAP = { bounce: 0, duration: 0.3, type: "spring" } as const;
/** Exits are shorter than entrances. */
export const EXIT = { duration: 0.12, ease: EASE_OUT } as const;
/** A loss shakes the readout once, quickly. */
export const SHAKE = { duration: 0.3, ease: EASE_OUT } as const;
/** A milestone or a win swells the readout and lets it settle. */
export const PULSE = { bounce: 0.3, duration: 0.35, type: "spring" } as const;

/** beUI's primary as text: the site's accent, readable on every surface. */
export const PRIMARY_TEXT = "text-brand-text";

/** How hot a multiplier reads; "jackpot" only when a game asks for it. */
export type Heat = "cool" | "hot" | "jackpot" | "warm";

/**
 * Cool under 2x, warm to 10x, hot beyond. Readouts, history and tiles colour
 * by it, so size reads without the digits.
 */
export function heat(multiplier: number): Exclude<Heat, "jackpot"> {
	if (multiplier >= 10) {
		return "hot";
	}
	return multiplier >= 2 ? "warm" : "cool";
}

export const HEAT_TEXT = {
	cool: "text-foreground",
	hot: "text-brand-text",
	warm: "text-success",
} as const;
export const HEAT_PILL: Record<Heat, string> = {
	cool: "bg-foreground/5 text-muted-foreground",
	hot: "bg-brand/15 text-brand-text",
	// Opt-in through GameHistory's `tier`, for games that mark 100x and up.
	jackpot: "bg-brand text-brand-foreground",
	warm: "bg-success/15 text-success",
};

// Truncated, never rounded up: a 10,960x payout reads 10.9Kx, not 11Kx.
const COMPACT = new Intl.NumberFormat("en", {
	maximumFractionDigits: 1,
	notation: "compact",
	roundingMode: "trunc",
});

/**
 * Large values: compact up to trillions, then scientific (1.4e100), since
 * compact notation stops at T and would print 1e100 as a 100-digit string.
 */
function formatLarge(multiplier: number): string {
	if (multiplier < 1e15) {
		return COMPACT.format(multiplier);
	}
	// From toExponential, not log10: 1e100 / 10 ** 100 is 0.999….
	const [mantissa, exponent] = multiplier.toExponential(6).split("e");
	return `${Math.floor(Number(mantissa) * 10) / 10}e${Number(exponent)}`;
}

/**
 * A callback with one identity for the component's life that runs the latest
 * render's code.
 */
export function useStable<A extends unknown[], R>(fn: (...args: A) => R) {
	const ref = useRef(fn);
	useLayoutEffect(() => {
		ref.current = fn;
	});
	return useCallback((...args: A) => ref.current(...args), []);
}

/** Floors to two decimals. The 1e-9 keeps 2.3 from flooring to 2.29. */
export function floor2(value: number): number {
	return Math.floor(value * 100 + 1e-9) / 100;
}

/** A multiplier's number without the sign: 2.50, or 12.5K when large. */
export function formatOdds(multiplier: number): string {
	return multiplier < 10_000 ? multiplier.toFixed(2) : formatLarge(multiplier);
}

/** A multiplier as the games show it: 2.50x, or 12.5Kx when large. */
export function formatMultiplier(multiplier: number): string {
	return `${formatOdds(multiplier)}x`;
}

/** Scale and menu labels: 1.5x, 2x, 1.2Kx. */
export function formatShort(multiplier: number): string {
	const text =
		multiplier < 1000
			? String(Number(multiplier.toFixed(2)))
			: formatLarge(multiplier);
	return `${text}x`;
}

export interface GameHistoryEntry {
	id: number;
	value: number;
}

function History({
	"aria-label": ariaLabel,
	className,
	emptyLabel,
	history,
	reduce,
	tier = heat,
}: {
	"aria-label": string;
	className?: string;
	/** Shown before the first round, e.g. "Recent rounds show here". */
	emptyLabel: string;
	history: GameHistoryEntry[];
	reduce: boolean;
	/** Pill colour per value; return "jackpot" to mark a top tier. */
	tier?: (value: number) => Heat;
}) {
	return (
		<ul
			aria-label={ariaLabel}
			className={cn(
				"mask-r-from-85% flex items-center gap-1.5 overflow-hidden",
				className
			)}
		>
			<AnimatePresence initial={false} mode="popLayout">
				{history.length === 0 ? (
					<motion.li
						animate={{ opacity: 1 }}
						className="text-muted-foreground text-xs"
						exit={{ opacity: 0, transition: EXIT }}
						initial={false}
						key="empty"
					>
						{emptyLabel}
					</motion.li>
				) : (
					history.map((entry) => (
						<motion.li
							animate={{ opacity: 1, scale: 1, x: 0 }}
							className={cn(
								"shrink-0 rounded-full px-2 py-0.5 font-medium text-xs tabular-nums",
								HEAT_PILL[tier(entry.value)]
							)}
							exit={{ opacity: 0, transition: EXIT }}
							initial={
								reduce ? { opacity: 0 } : { opacity: 0, scale: 0.9, x: -8 }
							}
							key={entry.id}
							layout={!reduce}
							transition={reduce ? { duration: 0.15 } : SPRING_LAYOUT}
						>
							{formatMultiplier(entry.value)}
						</motion.li>
					))
				)}
			</AnimatePresence>
		</ul>
	);
}

/** Recent rounds, newest first, sliding in from the left. */
export const GameHistory = memo(History);
GameHistory.displayName = "GameHistory";

/** `live` shows a dot; `won` and `lost` a check or cross and a colour. */
export type EyebrowState = "idle" | "live" | "lost" | "won";

const EYEBROW_TEXT: Record<EyebrowState, string> = {
	idle: "text-muted-foreground",
	live: "text-muted-foreground",
	lost: "text-destructive",
	won: PRIMARY_TEXT,
};

function EyebrowIcon({ state }: { state: Exclude<EyebrowState, "idle"> }) {
	if (state === "live") {
		return <span className="size-1.5 rounded-full bg-brand" />;
	}
	return state === "won" ? (
		<Check className="size-3.5" strokeWidth={3} />
	) : (
		<X className="size-3.5" strokeWidth={3} />
	);
}

/**
 * The small state label over a readout, with a live dot while a round plays
 * and a check or cross once it ends.
 */
export function GameEyebrow({
	className,
	label,
	reduce,
	state,
}: {
	className?: string;
	label: string;
	reduce: boolean;
	state: EyebrowState;
}) {
	return (
		<p
			className={cn(
				"flex h-4 min-w-0 max-w-full items-center gap-1.5 font-medium text-xs transition-colors duration-150",
				EYEBROW_TEXT[state],
				className
			)}
		>
			<AnimatePresence initial={false} mode="popLayout">
				{state === "idle" ? null : (
					<motion.span
						animate={{ filter: "blur(0px)", opacity: 1, scale: 1 }}
						aria-hidden="true"
						className="grid size-3.5 shrink-0 place-items-center"
						exit={{ opacity: 0, transition: EXIT }}
						initial={
							reduce
								? { opacity: 0 }
								: { filter: "blur(4px)", opacity: 0, scale: 0.25 }
						}
						key={state}
						transition={SWAP}
					>
						<EyebrowIcon state={state} />
					</motion.span>
				)}
			</AnimatePresence>
			{/* A longer label ends in dots instead of wrapping out of its row. */}
			<span className="min-w-0 truncate">{label}</span>
		</p>
	);
}

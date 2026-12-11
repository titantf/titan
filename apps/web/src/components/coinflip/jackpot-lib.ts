// Pure helpers of the Super Jackpot view (unit-tested).
import { formatClock, formatCredits } from "@/lib/format";

import type { JackpotParticipant } from "./types";

/** Monochrome slice shades (cycled); rows show the same shade as a swatch. */
export const SHADES = [
	"var(--color-foreground)",
	"color-mix(in oklch, var(--color-foreground) 70%, transparent)",
	"color-mix(in oklch, var(--color-foreground) 50%, transparent)",
	"color-mix(in oklch, var(--color-foreground) 35%, transparent)",
	"color-mix(in oklch, var(--color-foreground) 22%, transparent)",
	"color-mix(in oklch, var(--color-foreground) 12%, transparent)",
];

/** Shade of the participant at `index` (same order as the donut). */
export const shadeAt = (index: number) =>
	SHADES[index % SHADES.length] ?? SHADES[0];

/**
 * m:ss until `target`. The clock starts after mount (`null` before): the
 * server and the hydrating client would otherwise render different labels.
 */
export function countdownState(target: string, now: number | null) {
	if (now === null) {
		return { done: false, label: "–:––" };
	}
	const ms = Math.max(0, new Date(target).getTime() - now);
	return { done: ms === 0, label: formatClock(ms) };
}

/** One text node: a <title> with several children breaks hydration. */
export const sliceTitle = (p: JackpotParticipant) =>
	`${p.player?.name ?? "Player"}: ${formatCredits(p.deposit)} (${p.chance.toFixed(2)}%)`;

/** Full turns the wheel makes before it stops. */
const DRAW_TURNS = 6;

/**
 * How far the wheel turns (degrees, clockwise) to stop with the winner's
 * slice under the pointer at the top, or null when the winner has no slice.
 * Slices start at the top and run clockwise in `participants` order. It
 * stops inside the slice, not always dead centre: where is fixed by the
 * round number, so every viewer sees the same stop.
 */
export function landingTurn(
	participants: readonly JackpotParticipant[],
	winnerId: string | undefined,
	round: number
): number | null {
	const sum = participants.reduce((total, p) => total + p.deposit, 0);
	if (!(winnerId && sum > 0)) {
		return null;
	}
	let before = 0;
	for (const p of participants) {
		if (p.player?.userId === winnerId) {
			// Between 20% and 80% of the way through the slice.
			const within = 0.2 + (((round * 37) % 61) / 60) * 0.6;
			const at = ((before + p.deposit * within) / sum) * 360;
			return DRAW_TURNS * 360 - at;
		}
		before += p.deposit;
	}
	return null;
}

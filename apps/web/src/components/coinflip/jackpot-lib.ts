// Pure helpers of the Super Jackpot view (unit-tested).
import { coinsText } from "@hype/contracts/coinflip";
import { formatClock, formatCredits } from "@/lib/format";

import type { JackpotParticipant, JackpotResult } from "./types";

/** The pot of a round as it stood just before its draw. */
export interface DrawnPot {
	participants: JackpotParticipant[];
	round: number;
}

/** A round that is being drawn. */
export interface DrawnRound extends DrawnPot {
	/** Null while the server has not told the winner yet. */
	result: JackpotResult | null;
}

/**
 * What the page shows of a round that is over: the pot until the winner is
 * known, then the winner. Nothing for a pot of one, which is never drawn
 * (those coins went back), or for a round that ended without a winner.
 */
export function drawOf(
	pot: DrawnPot | null,
	result: JackpotResult | undefined
): DrawnRound | null {
	if (!pot) {
		return null;
	}
	if (result) {
		return result.ended && result.message ? { ...pot, result } : null;
	}
	return pot.participants.length > 1 ? { ...pot, result: null } : null;
}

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

/** A player's part of the pot: Lucky Coins, or cents in a round of items. */
export const partOf = (p: JackpotParticipant) =>
	p.coins > 0 ? p.coins : p.deposit;

/** One text node: a <title> with several children breaks hydration. */
export const sliceTitle = (p: JackpotParticipant) =>
	`${p.player?.name ?? "Player"}: ${p.coins > 0 ? coinsText(p.coins) : formatCredits(p.deposit)} (${p.chance.toFixed(2)}%)`;

/** Strip length of one whole pot (px), and how wide one avatar is in it. */
const LAP_MIN_PX = 960;
const LAP_MAX_PX = 4800;
const AVATAR_PX = 56;
/** Roughly how far the strip slides before it stops (px). */
const SLIDE_PX = 5760;

/** One player's slot on the strip: as wide as their share of the pot. */
export interface StripSlot {
	/** How often the avatar is repeated to fill the slot. */
	avatars: number;
	participant: JackpotParticipant;
	widthPx: number;
}

export interface DrawStrip {
	/** Length of one whole pot on the strip (px). */
	lapPx: number;
	/** How often the pot is repeated, so the window is never empty. */
	laps: number;
	slots: StripSlot[];
	/** Where the strip rests (px from its start), or null: no winner on it. */
	stopPx: number | null;
}

/**
 * The strip of the draw: the pot laid out from left to right in
 * `participants` order, every slot as wide as that player's chance, and
 * repeated so it can slide past the pointer. It stops inside the winner's
 * slot, not always dead centre: where is fixed by the round number, so
 * every viewer sees the same stop. The server has picked the winner before
 * this is drawn; the strip only shows it.
 */
export function drawStrip(
	participants: readonly JackpotParticipant[],
	winnerId: string | undefined,
	round: number
): DrawStrip | null {
	const sum = participants.reduce((total, p) => total + partOf(p), 0);
	if (sum <= 0) {
		return null;
	}
	const lapPx = Math.min(
		LAP_MAX_PX,
		Math.max(LAP_MIN_PX, participants.length * AVATAR_PX)
	);
	const turns = Math.max(2, Math.round(SLIDE_PX / lapPx));
	const slots: StripSlot[] = [];
	let before = 0;
	let stopPx: number | null = null;
	for (const participant of participants) {
		const widthPx = (partOf(participant) / sum) * lapPx;
		if (winnerId && participant.player?.userId === winnerId) {
			// Between 20% and 80% of the way through the slot.
			const within = 0.2 + (((round * 37) % 61) / 60) * 0.6;
			stopPx = (1 + turns) * lapPx + before + widthPx * within;
		}
		slots.push({
			avatars: Math.max(1, Math.round(widthPx / AVATAR_PX)),
			participant,
			widthPx,
		});
		before += widthPx;
	}
	// One pot to the left of where it starts, one to the right of where it ends.
	return { lapPx, laps: turns + 3, slots, stopPx };
}

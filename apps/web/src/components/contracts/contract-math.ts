import { compactNumber } from "@hype/contracts/number-format";

import type { ContractCardData, ContractDifficulty } from "./types";

/** 5,000, then 12.4K (the site-wide rule). */
export const formatCount = (n: number): string =>
	compactNumber(Math.max(0, Math.floor(n)));

/** Progress held between 0 and the goal (whole numbers). */
export function clampProgress(progress: number, goal: number): number {
	if (!(Number.isFinite(progress) && Number.isFinite(goal)) || goal <= 0) {
		return 0;
	}
	return Math.min(Math.max(Math.floor(progress), 0), goal);
}

/**
 * How far along, 0 to 100, rounded down so a bar only reads 100 when the
 * goal is met.
 */
export function progressPercent(progress: number, goal: number): number {
	if (!Number.isFinite(goal) || goal <= 0) {
		return 0;
	}
	return Math.floor((clampProgress(progress, goal) / goal) * 100);
}

/** A contract is complete once the server stamps it. */
export function isComplete(c: Pick<ContractCardData, "completedAt">): boolean {
	return c.completedAt !== null;
}

export function completedCount(
	contracts: Pick<ContractCardData, "completedAt">[]
): number {
	return contracts.filter(isComplete).length;
}

/** Every contract of a set is done (an empty set is not). */
export function allComplete(
	contracts: Pick<ContractCardData, "completedAt">[]
): boolean {
	return contracts.length > 0 && contracts.every(isComplete);
}

/** Bar segments: one per step for small goals ("Win 3 rounds"), else 10. */
export function segmentsFor(goal: number): number {
	return goal >= 2 && goal <= 10 ? Math.floor(goal) : 10;
}

export const DIFFICULTY_LABEL: Record<ContractDifficulty, string> = {
	easy: "Easy",
	elite: "Elite",
	hard: "Hard",
	medium: "Medium",
};

/** "No. 4127": a stable file number from the contract id, for the dossier. */
export function fileNumber(id: string): string {
	let h = 0;
	for (const ch of id) {
		// kept to 32 bits; exact, as h * 31 + a code point stays below 2^53
		h = (h * 31 + (ch.codePointAt(0) ?? 0)) % 2 ** 32;
	}
	return `No. ${String(h % 10_000).padStart(4, "0")}`;
}

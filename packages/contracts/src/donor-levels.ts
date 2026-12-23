/*
 * Donor levels (#676): a player's lifetime total given to titan, in US cents.
 * The total counts every payment (Titan+ and legacy donations, `Donation`,
 * converted at the rate of their day) and every item gift the trade bot
 * received (`TradeBotDonation`, valued on the day). A refunded payment's row
 * is removed and a gift Steam took back is "reversed", so neither counts.
 * Worked out by apps/server/src/services/titles/donor-level-titles.ts.
 *
 * Five levels, Supporter at US$1 up to Titan at US$500. Only the level is
 * public, never the total.
 *
 * One copy for the server and the website. No imports: client components load
 * it (zod-free.test.ts).
 */

export const DONOR_LEVELS = [
	{ cents: 100, level: 1, name: "Supporter" },
	{ cents: 2500, level: 2, name: "Backer" },
	{ cents: 7500, level: 3, name: "Patron" },
	{ cents: 20_000, level: 4, name: "Benefactor" },
	{ cents: 50_000, level: 5, name: "Titan" },
] as const;

export type DonorLevelName = (typeof DONOR_LEVELS)[number]["name"];

/** What a profile shows of a donor: the level, never the total. */
export interface DonorLevel {
	/** 1 to 5. */
	level: number;
	name: DonorLevelName;
	/** The next level and the lifetime total it starts at; null at the top. */
	next: { cents: number; name: DonorLevelName } | null;
}

/** The level a lifetime total (US cents) reaches, or null below US$1. */
export function donorLevelFor(
	cents: number | null | undefined
): DonorLevel | null {
	const total = typeof cents === "number" && Number.isFinite(cents) ? cents : 0;
	let index = -1;
	for (const [i, step] of DONOR_LEVELS.entries()) {
		if (total >= step.cents) {
			index = i;
		}
	}
	const reached = DONOR_LEVELS[index];
	if (!reached) {
		return null;
	}
	const next = DONOR_LEVELS[index + 1];
	return {
		level: reached.level,
		name: reached.name,
		next: next ? { cents: next.cents, name: next.name } : null,
	};
}

/**
 * `level` raised to at least `least`, the level staff set by hand (#1431).
 * Unchanged when it is already as high.
 */
export function raiseDonorLevel(
	level: DonorLevel | null,
	least: number
): DonorLevel | null {
	const step = DONOR_LEVELS.find((s) => s.level === least);
	return !step || (level && level.level >= step.level)
		? level
		: donorLevelFor(step.cents);
}

/** A donor level as 1 to 5. */
export const donorStep = (level: number): number =>
	Math.min(
		DONOR_LEVELS.length,
		Math.max(1, Math.floor(Number.isFinite(level) ? level : 1))
	);

/** "Patron, donor level 3". */
export function donorLevelLabel(level: number): string {
	const step = donorStep(level);
	const name = DONOR_LEVELS[step - 1]?.name ?? "Supporter";
	return `${name}, donor level ${step}`;
}

/** "Patron, donor level 3: Benefactor from US$200 given in total". */
export function donorLevelDetail(level: DonorLevel): string {
	const head = donorLevelLabel(level.level);
	return level.next
		? `${head}: ${level.next.name} from US$${Math.round(level.next.cents / 100)} given in total`
		: `${head}, the top level`;
}

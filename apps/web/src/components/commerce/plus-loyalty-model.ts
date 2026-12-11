/**
 * Titan+ loyalty: the longer someone has had Titan+, the higher their crest.
 * Pure data and maths, no React, so the server can share it later.
 *
 * Tenure is "months with Titan+": time actually spent subscribed, added up
 * across every stretch (card, keys, gifts, coupons). A lapse pauses it, it
 * never resets it. Prepaid time still to come and the free trial do not count.
 * The server works it out and the site only receives the number. No page
 * shows the ladder or anyone's progress while the server sends no tenure:
 * this model and the crest art (plus-crest.tsx) are kept for that page.
 */

export type PlusTierId =
	| "steel"
	| "bronze"
	| "silver"
	| "gold"
	| "platinum"
	| "ruby"
	| "obsidian"
	| "titan";

export interface PlusTier {
	id: PlusTierId;
	/** 1-based, for "Tier 4 of 8". */
	index: number;
	/** Months with Titan+ needed to reach it. */
	months: number;
	name: string;
	/** What the tier adds, besides its crest. Shown on the ladder. */
	reward: string;
}

export const PLUS_TIERS: readonly PlusTier[] = [
	{
		id: "steel",
		index: 1,
		months: 1,
		name: "Steel",
		reward: "Your crest next to your name, on the site and in game",
	},
	{
		id: "bronze",
		index: 2,
		months: 3,
		name: "Bronze",
		reward: "Bronze Heart frame for your avatar",
	},
	{
		id: "silver",
		index: 3,
		months: 6,
		name: "Silver",
		reward: "Your in-game Plus tag turns silver",
	},
	{
		id: "gold",
		index: 4,
		months: 12,
		name: "Gold",
		reward: "Gold nameplate, and the server toasts your anniversary",
	},
	{
		id: "platinum",
		index: 5,
		months: 24,
		name: "Platinum",
		reward: "Platinum profile banner",
	},
	{
		id: "ruby",
		index: 6,
		months: 36,
		name: "Ruby",
		reward: "Ruby name style",
	},
	{
		id: "obsidian",
		index: 7,
		months: 48,
		name: "Obsidian",
		reward: "Ember trail effect on your avatar",
	},
	{
		id: "titan",
		index: 8,
		months: 60,
		name: "Titan",
		reward: "The Titan crest in full colour, and a name style to match",
	},
];

export const tierById = (id: PlusTierId): PlusTier =>
	PLUS_TIERS.find((t) => t.id === id) ?? (PLUS_TIERS[0] as PlusTier);

const whole = (months: number): number =>
	Number.isFinite(months) && months > 0 ? Math.floor(months) : 0;

/** Highest tier reached, or null before the first month is done. */
export function plusTierFor(months: number): PlusTier | null {
	const m = whole(months);
	let reached: PlusTier | null = null;
	for (const tier of PLUS_TIERS) {
		if (m >= tier.months) {
			reached = tier;
		}
	}
	return reached;
}

export interface PlusLoyalty {
	months: number;
	/** Months still needed for `next` (0 at the top). */
	monthsToNext: number;
	next: PlusTier | null;
	/** 0 to 1 through the current step (1 at the top). */
	stepProgress: number;
	tier: PlusTier | null;
}

export function plusLoyalty(months: number): PlusLoyalty {
	const m = whole(months);
	const tier = plusTierFor(m);
	const next = PLUS_TIERS.find((t) => t.months > m) ?? null;
	if (!next) {
		return { monthsToNext: 0, months: m, next, stepProgress: 1, tier };
	}
	const from = tier?.months ?? 0;
	return {
		monthsToNext: next.months - m,
		months: m,
		next,
		stepProgress: (m - from) / (next.months - from),
		tier,
	};
}

/** "1 month", "11 months", "1 year", "2 years 3 months". */
export function formatTenure(months: number): string {
	const m = whole(months);
	const years = Math.floor(m / 12);
	const rest = m % 12;
	const mo = (n: number) => `${n} month${n === 1 ? "" : "s"}`;
	if (years === 0) {
		return mo(rest);
	}
	const y = `${years} year${years === 1 ? "" : "s"}`;
	return rest ? `${y} ${mo(rest)}` : y;
}

/** Short tick label for the ladder: "1 mo", "6 mo", "1 yr", "5 yr". */
export const milestoneLabel = (months: number): string =>
	months < 12 ? `${months} mo` : `${months / 12} yr`;

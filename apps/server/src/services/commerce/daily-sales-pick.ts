// Daily shop sales: which items go on sale and by how much. Pure (no database,
// no clock, randomness passed in), so the rules are tested on their own.
import {
	DAILY_SALE_LIMITS,
	type DailySaleSettings,
} from "@hype/contracts/daily-sales";

const DAY_MS = 86_400_000;

/** UTC calendar day of `at`, `YYYY-MM-DD`. */
export const dayKey = (at: Date): string => at.toISOString().slice(0, 10);

/** First and last instant (exclusive) of a UTC day key. */
export function dayBounds(day: string): { endsAt: Date; startsAt: Date } {
	const startsAt = new Date(`${day}T00:00:00.000Z`);
	return { endsAt: new Date(startsAt.getTime() + DAY_MS), startsAt };
}

/** Returns an integer in [0, n). */
export type RandomInt = (n: number) => number;

export interface SaleCandidate {
	id: string;
	quality: string;
	type: string;
}

export interface SalePick {
	id: string;
	/** Whole percent. */
	percent: number;
	/** Staff pinned it for the day. */
	pinned: boolean;
}

/** Every discount staff allow, ascending: multiples of the step in [min, max]. */
export function discountSteps(
	settings: Pick<DailySaleSettings, "maxPercent" | "minPercent">
): number[] {
	const { step } = DAILY_SALE_LIMITS.percent;
	const steps: number[] = [];
	for (let p = settings.minPercent; p <= settings.maxPercent; p += step) {
		steps.push(p);
	}
	return steps;
}

/**
 * One discount from `steps` (ascending). Small discounts are more common: the
 * smallest step is `steps.length` times as likely as the largest.
 */
export function rollDiscount(steps: readonly number[], random: RandomInt) {
	const total = (steps.length * (steps.length + 1)) / 2;
	let roll = random(total);
	for (const [index, percent] of steps.entries()) {
		roll -= steps.length - index;
		if (roll < 0) {
			return percent;
		}
	}
	return steps[0] ?? 0;
}

function shuffled<T>(list: readonly T[], random: RandomInt): T[] {
	const out = [...list];
	for (let i = out.length - 1; i > 0; i -= 1) {
		const j = random(i + 1);
		[out[i], out[j]] = [out[j] as T, out[i] as T];
	}
	return out;
}

/**
 * Pick up to `settings.count` items and their discounts.
 *
 * - `pins` (staff) come first, in their order, and may repeat.
 * - Items in `recent` (on sale in the last days) are never picked at random:
 *   a day with too few others has fewer deals.
 * - No item type and no rarity takes more than a third of the deals (at
 *   least one each) while others are left, so the day is a mix.
 * - The first pick gets the largest allowed discount (the headline deal), the
 *   others a weighted random one.
 */
export function pickDailySales(
	candidates: readonly SaleCandidate[],
	settings: Pick<DailySaleSettings, "count" | "maxPercent" | "minPercent">,
	random: RandomInt,
	{
		pins = [],
		recent = new Set(),
	}: { pins?: readonly string[]; recent?: ReadonlySet<string> } = {}
): SalePick[] {
	const steps = discountSteps(settings);
	if (steps.length === 0) {
		return [];
	}
	const byId = new Map(candidates.map((c) => [c.id, c]));
	const chosen = pins
		.flatMap((id) => byId.get(id) ?? [])
		.slice(0, settings.count);
	const pinned = new Set(chosen.map((c) => c.id));
	const pool = shuffled(
		candidates.filter((c) => !(pinned.has(c.id) || recent.has(c.id))),
		random
	);
	fillMixed(chosen, pool, settings.count);
	const top = steps.at(-1) ?? 0;
	return chosen.map((c, index) => ({
		id: c.id,
		percent: index === 0 ? top : rollDiscount(steps, random),
		pinned: pinned.has(c.id),
	}));
}

/**
 * Add items of `pool`, in its order, until `chosen` holds `count`: first only
 * those that keep types and rarities mixed, then only types, then any.
 */
function fillMixed(
	chosen: SaleCandidate[],
	pool: readonly SaleCandidate[],
	count: number
) {
	const cap = Math.max(1, Math.ceil(count / 3));
	const room = (key: "quality" | "type", item: SaleCandidate) =>
		chosen.filter((c) => c[key] === item[key]).length < cap;
	const rules: ((item: SaleCandidate) => boolean)[] = [
		(item) => room("type", item) && room("quality", item),
		(item) => room("type", item),
		() => true,
	];
	for (const fits of rules) {
		for (const item of pool) {
			if (chosen.length >= count) {
				return;
			}
			if (!chosen.includes(item) && fits(item)) {
				chosen.push(item);
			}
		}
	}
}

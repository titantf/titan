// Daily shop sales: which items go on sale and by how much. Pure (no database,
// no clock, randomness passed in), so the rules are tested on their own.
import type { DailySaleSettings } from "@hype/contracts/daily-sales";
import { DAILY_SALE_LIMITS } from "@hype/contracts/daily-sales";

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
	type: string;
}

export interface SalePick {
	id: string;
	/** Whole percent. */
	percent: number;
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
 * - Items in `recent` (on sale in the last days) are only used when there are
 *   not enough others, so the deals change from day to day.
 * - No item type takes more than a third of the deals (at least one each)
 *   while other types are left, so one big category does not fill the day.
 * - The first pick gets the largest allowed discount (the headline deal), the
 *   others a weighted random one.
 */
export function pickDailySales(
	candidates: readonly SaleCandidate[],
	settings: Pick<DailySaleSettings, "count" | "maxPercent" | "minPercent">,
	random: RandomInt,
	recent: ReadonlySet<string> = new Set()
): SalePick[] {
	const steps = discountSteps(settings);
	if (!(steps.length && candidates.length)) {
		return [];
	}
	const fresh = shuffled(
		candidates.filter((c) => !recent.has(c.id)),
		random
	);
	const repeats = shuffled(
		candidates.filter((c) => recent.has(c.id)),
		random
	);
	const pool = [...fresh, ...repeats];
	const count = Math.min(settings.count, pool.length);
	const perType = Math.max(1, Math.ceil(count / 3));
	const taken = new Map<string, number>();
	const chosen: SaleCandidate[] = [];
	const skipped: SaleCandidate[] = [];
	for (const candidate of pool) {
		if (chosen.length === count) {
			break;
		}
		const used = taken.get(candidate.type) ?? 0;
		if (used >= perType) {
			skipped.push(candidate);
			continue;
		}
		taken.set(candidate.type, used + 1);
		chosen.push(candidate);
	}
	// Fewer types than the cap allows for: fill up with the items it skipped.
	chosen.push(...skipped.slice(0, count - chosen.length));
	const top = steps.at(-1) ?? 0;
	return chosen.map((c, index) => ({
		id: c.id,
		percent: index === 0 ? top : rollDiscount(steps, random),
	}));
}

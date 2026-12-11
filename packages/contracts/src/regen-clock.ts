/**
 * A tank that refills from the server clock, shared by the arcade games (the
 * farm's drips, Fort Fortune's spins). Regen adds one unit per `regenMs` up
 * to `regenCap`; bonus units may stack above it, up to `bonusCap`. The
 * server stores only a count and a timestamp and works the rest out on read,
 * so a client clock never matters. Zod free: client bundles import it.
 */

export interface RegenClock {
	/** When the next regen tick counts from (ms since epoch). */
	at: number;
	/** Units stored at `at`. */
	count: number;
}

export interface RegenRules {
	/** Bonus units may stack up to this. */
	bonusCap: number;
	/** Regen fills only up to this. */
	regenCap: number;
	/** One unit every this many milliseconds while below `regenCap`. */
	regenMs: number;
}

/**
 * The tank at `now`. A count at or above the cap (bonus units) never
 * regenerates and restarts the clock at `now`, so spending below the cap
 * later starts a fresh interval. A clock in the future (clock skew) is
 * treated as `now`.
 */
export function regenAt(
	clock: RegenClock,
	now: number,
	rules: RegenRules
): RegenClock {
	const { regenCap, regenMs } = rules;
	if (clock.count >= regenCap) {
		return { at: now, count: clock.count };
	}
	const since = Math.max(0, now - clock.at);
	const ticks = Math.floor(since / regenMs);
	const count = Math.min(regenCap, clock.count + ticks);
	if (count >= regenCap) {
		return { at: now, count };
	}
	return { at: Math.min(now, clock.at + ticks * regenMs), count };
}

/** Add bonus units: may pass the regen cap, never `bonusCap`, never lowers the tank. */
export function addRegenBonus(
	clock: RegenClock,
	amount: number,
	now: number,
	rules: RegenRules
): RegenClock {
	const current = regenAt(clock, now, rules);
	const count = Math.min(
		rules.bonusCap,
		Math.max(current.count, current.count + amount)
	);
	return count >= rules.regenCap
		? { at: now, count }
		: { at: current.at, count };
}

/** Spend units (the caller checked there are enough). Regen continues from the same clock. */
export function spendRegen(
	clock: RegenClock,
	amount: number,
	now: number,
	rules: RegenRules
): RegenClock {
	const current = regenAt(clock, now, rules);
	return { at: current.at, count: current.count - amount };
}

/** Seconds to the next regen unit (null when regen is idle: at or above the cap). */
export function nextRegenInSeconds(
	clock: RegenClock,
	now: number,
	rules: RegenRules
): number | null {
	const current = regenAt(clock, now, rules);
	if (current.count >= rules.regenCap) {
		return null;
	}
	return Math.ceil((current.at + rules.regenMs - now) / 1000);
}

/**
 * Seconds until regen reaches the cap, from the units held and the seconds
 * to the next unit (0 when already there). Clients use it between server
 * answers.
 */
export function regenSecondsToFull(
	count: number,
	nextIn: number | null,
	rules: RegenRules
): number {
	const missing = rules.regenCap - count;
	if (missing <= 0 || nextIn === null) {
		return 0;
	}
	return nextIn + (missing - 1) * (rules.regenMs / 1000);
}

/** Seconds until regen reaches the cap (0 when already there). */
export function regenFullInSeconds(
	clock: RegenClock,
	now: number,
	rules: RegenRules
): number {
	const current = regenAt(clock, now, rules);
	return regenSecondsToFull(
		current.count,
		nextRegenInSeconds(current, now, rules),
		rules
	);
}

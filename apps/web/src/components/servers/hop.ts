import type { Row } from "./browser-model";

/**
 * The longest wait between two hops. A browser timer over 2,147,483,647 ms
 * (about 24 days) fires at once, over and over.
 */
export const MAX_HOP_MS = 7 * 24 * 3_600_000;

/** Whether the timer can run with this wait: at least a second, up to a week. */
export const canHop = (intervalMs: number): boolean =>
	intervalMs >= 1000 && intervalMs <= MAX_HOP_MS;

/**
 * The next server of the hop timer: any of the pool, but not the one it joined
 * last while there is another. Null with nothing to join.
 */
export function nextHop(
	pool: readonly Row[],
	lastId: string | null,
	random: () => number = Math.random
): Row | null {
	const others = pool.filter((row) => row.server.serverId !== lastId);
	const from = others.length > 0 ? others : pool;
	return from[Math.floor(random() * from.length)] ?? null;
}

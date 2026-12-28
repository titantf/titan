import type { Row } from "./browser-model";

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

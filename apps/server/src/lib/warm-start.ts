// What a new process reads before it says it is ready, so its first visitors do
// not pay for it: the XP of every player (each profile page waits for it), the
// item catalog (each item page waits for it) and the emotes (a text drawn
// without them shows `:name:`).
import { log } from "evlog";

import { ensureEmoteCache } from "../services/core/format";
import { catalogNames } from "../services/item-catalog";
import { rankTable } from "../services/stats/rank-table";

/** A slow database holds a start back this long at most. */
export const WARM_START_LIMIT_MS = 15_000;

type Load = () => Promise<unknown>;

export const WARM_LOADS: Record<string, Load> = {
	emotes: ensureEmoteCache,
	"item-catalog": catalogNames,
	"rank-table": rankTable,
};

/**
 * Runs the loads together and waits for them, up to the limit. One that is late
 * goes on in the background, and one that fails is read again by the first
 * visitor: neither stops the start.
 */
export async function warmStart(
	loads: Record<string, Load> = WARM_LOADS,
	limitMs = WARM_START_LIMIT_MS
): Promise<void> {
	const waiting = new Set(Object.keys(loads));
	const limit = Promise.withResolvers<void>();
	const timer = setTimeout(limit.resolve, limitMs);
	const all = Promise.all(
		Object.entries(loads).map(async ([name, load]) => {
			try {
				await load();
			} catch (error) {
				log.error({
					action: "start.warm_failed",
					error: error instanceof Error ? error.message : String(error),
					load: name,
				});
			}
			waiting.delete(name);
		})
	);
	await Promise.race([all, limit.promise]);
	clearTimeout(timer);
	if (waiting.size > 0) {
		log.warn({ action: "start.warm_late", limitMs, loads: [...waiting] });
	}
}

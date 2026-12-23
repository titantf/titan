// The after-the-write hook of the medal items (#226, #769, ./items.ts): when
// a player's level crosses a medal's mark (core/career-xp.ts, seasons/xp.ts)
// or a row that can earn a medal is written (jobs/stream/medal-routes.ts),
// `syncMedalsSoon` gives them the medal in the background, marked new. One
// player at a time, so a burst (a season end) stays light on the database; a
// player already waiting is not queued twice. Light on purpose (items.ts
// loads on first use), so the XP code can import it without a cycle.
//
// Off until the server's boot calls `startMedalSync`: scripts and other test
// suites hand out no medals by the way.
import type { mongoose } from "@hype/db";
import { ambientSession } from "@hype/db/lib/tx";

import { logEvent } from "../../lib/request-log";

type Id = string | mongoose.Types.ObjectId;

let on = false;
const waiting = new Set<string>();
let draining: Promise<void> | null = null;

export const medalSyncOn = (): boolean => on;

/** Give medals as they are earned from now on (server boot, tests). */
export function startMedalSync(): void {
	on = true;
}

/** Stop, and forget who was waiting (tests). */
export function stopMedalSync(): void {
	on = false;
	waiting.clear();
}

/** Resolves once every sync asked for so far has finished (tests). */
export const medalSyncsSettled = (): Promise<void> =>
	draining ?? Promise.resolve();

async function drain(): Promise<void> {
	try {
		const { syncMedalItems } = await import("./items");
		// A Set gives rows added during the loop too, so it ends when empty.
		for (const userId of waiting) {
			waiting.delete(userId);
			try {
				// biome-ignore lint/performance/noAwaitInLoops: one player at a time on purpose
				await syncMedalItems(userId);
			} catch (error) {
				logEvent("warn", { action: "medals.sync_failed", userId }, error);
			}
		}
	} catch (error) {
		logEvent("warn", { action: "medals.sync_failed" }, error);
	} finally {
		draining = null;
	}
}

function enqueue(userId: Id): void {
	if (!on) {
		return;
	}
	waiting.add(String(userId));
	draining ??= drain();
}

/**
 * Give `userId` the medals they earned, in the background, never throwing.
 * Inside a transaction (`session` or the ambient one) it waits until the
 * session ends, so it reads what was committed. The daily catch-up job
 * (./catch-up.ts) and the player's own inventory read cover anything missed.
 */
export function syncMedalsSoon(
	userId: Id | null | undefined,
	session?: mongoose.ClientSession | null
): void {
	if (!(on && userId)) {
		return;
	}
	const tx = session?.inTransaction() ? session : ambientSession();
	if (tx) {
		tx.once("ended", () => enqueue(userId));
		return;
	}
	enqueue(userId);
}

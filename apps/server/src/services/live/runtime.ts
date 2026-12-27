// The live layer of one API process: the hint feed (which also wakes the game
// long-polls, ./game-wake.ts), the session sweep and the presence beat,
// started together at boot (index.ts) and stopped together at shutdown.
// `GET /api/live` (routes/live.ts) only serves while the feed is live;
// everything else about a stream is in ./connection.ts.
import { log } from "evlog";

import type { LiveFeedState } from "../../lib/health";
import { wakeAllGamePolls } from "../game/long-poll/wake";
import { type LiveFeed, startLiveFeed } from "./feed";
import { gameWakeRoutes } from "./game-wake";
import { liveHub } from "./hub";
import { startLauncherPresence } from "./launcher-presence";
import { startLivePresence } from "./presence";
import { liveControlRoutes, startSessionSweep } from "./session-watch";
import { closeLiveStreams, liveStreamCount } from "./streams";
import { liveTopicRoutes } from "./topic-routes";

interface LiveRuntime {
	feed: LiveFeed;
	stop: () => void;
}

// `bun --hot` re-evaluates modules: the runtime is process-wide state.
const registry = globalThis as {
	__hypeLiveRuntime?: LiveRuntime | null;
	/** The live layer ran in this process before and was stopped. */
	__hypeLiveStopped?: boolean;
};

/**
 * Start the live layer if it is not running and wait until the feed
 * delivers (or is known to be down: it keeps reopening by itself).
 */
export async function startLive(
	options: Pick<Parameters<typeof startLiveFeed>[0], "lookup" | "watch"> = {}
): Promise<LiveFeed> {
	if (!registry.__hypeLiveRuntime) {
		if (registry.__hypeLiveStopped) {
			// A hot reload stopped the feed: changes made since then were not
			// seen, so cursors from before must not be replayed.
			registry.__hypeLiveStopped = false;
			liveHub().reset();
		}
		const feed = startLiveFeed({
			...options,
			hub: liveHub(),
			onState: (state) => {
				log.info({ action: "live.feed", state });
				if (state === "live") {
					liveHub().heard();
				} else {
					// A stream that hears nothing must not look live: clients
					// reconnect, are refused while the feed is down, and poll.
					closeLiveStreams(state === "stopped" ? "shutdown" : "feed");
					// A held game long-poll would wait for a wake-up that cannot
					// come: woken now, it looks again by timer from here on.
					wakeAllGamePolls();
				}
			},
			routes: [
				...liveControlRoutes(),
				...gameWakeRoutes(),
				...liveTopicRoutes(),
			],
		});
		const stopSweep = startSessionSweep();
		const stopPresence = startLivePresence();
		const stopLaunchers = startLauncherPresence();
		registry.__hypeLiveRuntime = {
			feed,
			stop: () => {
				stopSweep();
				stopPresence();
				stopLaunchers();
			},
		};
	}
	const { feed } = registry.__hypeLiveRuntime;
	await feed.ready;
	return feed;
}

/** Feed state for the route, `/healthz` and tests ("stopped" when never started). */
export const liveFeedState = (): LiveFeedState =>
	registry.__hypeLiveRuntime?.feed.state() ?? "stopped";

/** Feed state, reopens and open streams (`/healthz`, `/metrics`). */
export const liveSnapshot = () => ({
	restarts: registry.__hypeLiveRuntime?.feed.restarts() ?? 0,
	state: liveFeedState(),
	streams: liveStreamCount(),
});

/** Stop the live layer and end every stream (shutdown, hot reload, tests). */
export async function stopLive(): Promise<void> {
	const runtime = registry.__hypeLiveRuntime;
	registry.__hypeLiveRuntime = null;
	if (runtime) {
		registry.__hypeLiveStopped = true;
	}
	runtime?.stop();
	await runtime?.feed.close();
	closeLiveStreams("shutdown");
}

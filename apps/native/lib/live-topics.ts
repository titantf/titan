// What each live hint (`@hype/contracts/live`) makes stale in the app's
// cache. Keys are `["api", path, ...]` (query-keys.ts), so a target names an
// API path, exactly or with everything below it. Platform-free (bun-tested).
import type { LiveTopicTable } from "@hype/contracts/live-hints";

import { paths } from "./query-keys";

/** Queries whose path is `path`, or (`below`) also any path under it. */
export interface LiveTarget {
	below?: boolean;
	path: string;
}

const exact = (path: string): LiveTarget => ({ path });
const below = (path: string): LiveTarget => ({ below: true, path });

/** Server heartbeats are frequent: refresh server data at most this often. */
export const SERVERS_MIN_GAP_MS = 10_000;

/**
 * Every contract topic: what the app refreshes, or null for topics it does not
 * show (casino games, feeds, web-only views and admin tools).
 */
export const liveTopics: LiveTopicTable<LiveTarget> = {
	activity: null,
	"admin-activity": null,
	"admin-game-sync": null,
	"admin-key-payments": null,
	"admin-orders": null,
	"admin-rcon": null,
	"admin-seeds": null,
	bingo: null,
	"birthday-gifts": null,
	blackjack: null,
	"bulk-jobs": null,
	"challenge-boards": null,
	challenges: null,
	coinflips: null,
	contracts: { targets: () => [exact(paths.contractsMine)] },
	crash: null,
	events: {
		targets: (id) =>
			id
				? [
						exact(paths.events),
						exact(paths.eventsRange),
						below(paths.event(id)),
					]
				: [below(paths.events)],
	},
	forum: {
		targets: () => [exact(paths.forumThreads), exact(paths.forumPinned)],
	},
	giveaways: {
		// The hint has the giveaway's id, an open page may be read by its number.
		targets: () => [below(paths.giveaways)],
	},
	"group-chats": null,
	"group-typing": null,
	"guild-log": null,
	jackpot: null,
	"key-order": null,
	"live-trades": null,
	// The round, and the viewer's numbers in it, a path below it.
	lottery: { targets: () => [below(paths.lottery)] },
	me: { targets: () => [exact(paths.me), exact(paths.notifications)] },
	messages: null,
	news: null,
	orders: null,
	poker: null,
	"post-counts": null,
	"reply-counts": null,
	roulette: null,
	safe: null,
	servers: {
		minGapMs: SERVERS_MIN_GAP_MS,
		targets: (id) =>
			id
				? [
						exact(paths.servers),
						exact(paths.playerCount),
						exact(paths.favoriteServers),
						exact(paths.server(id)),
					]
				: [below(paths.servers)],
	},
	social: null,
	trades: { targets: () => [below(paths.trades)] },
};

/** Data this new when the stream first opens is not asked for again. */
export const JUST_LOADED_MS = 10_000;

/**
 * True for a read that the screens of this start are loading or have just
 * loaded: the first `ready` of a run comes a moment after them, and without
 * this it would fetch every one of them a second time.
 */
export const justLoaded = (
	state: { dataUpdatedAt: number; fetchStatus: string; isInvalidated: boolean },
	now: number
): boolean =>
	state.fetchStatus === "fetching" ||
	(!state.isInvalidated && now - state.dataUpdatedAt < JUST_LOADED_MS);

/** Identity of a target (de-duplication). */
export const liveTargetKey = (target: LiveTarget): string =>
	`${target.below ? "below" : "exact"}:${target.path}`;

/** True when the query with `queryKey` is one `target` makes stale. */
export function matchesLiveTarget(
	queryKey: readonly unknown[],
	target: LiveTarget
): boolean {
	const [root, path] = queryKey;
	if (root !== "api" || typeof path !== "string") {
		return false;
	}
	return (
		path === target.path ||
		(target.below === true && path.startsWith(`${target.path}/`))
	);
}

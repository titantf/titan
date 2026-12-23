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
	"birthday-gifts": null,
	"challenge-boards": null,
	challenges: null,
	coinflips: null,
	contracts: { targets: () => [exact(paths.contractsMine)] },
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
	forum: { targets: () => [exact("/api/forum/threads")] },
	giveaways: {
		targets: (id) =>
			id
				? [exact(paths.giveaways), exact(paths.giveaway(id))]
				: [below(paths.giveaways)],
	},
	"guild-log": null,
	jackpot: null,
	"key-order": null,
	lottery: { targets: () => [exact(paths.lottery)] },
	me: { targets: () => [exact(paths.me), exact(paths.notifications)] },
	news: null,
	orders: null,
	"post-counts": null,
	"reply-counts": null,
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

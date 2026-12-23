// How many people are around right now: the numbers on the site's Play button
// (titan#1560). One small answer, shared by everyone.
import type { ServersNow } from "@hype/contracts/servers";
import { GLOBAL_CHAT_CHANNEL } from "@hype/db";

import { channelMemberIds } from "../chat/members";
import { regionAggregates } from "./browser-model";
import type { ServerView } from "./live";

/** How long one count is shared: the server list itself changes every 15 s. */
export const SERVERS_NOW_TTL_MS = 10_000;

/**
 * `playing` is the server list's own total, so the two never disagree; null
 * while the status check is stopped, because a 0 would be made up. `online`
 * is everyone on the website or on a game server, each once. Someone still
 * joining has no name yet and is only in `playing`, so it is never less.
 */
export function countNow(
	{ statusKnown, views }: { statusKnown: boolean; views: ServerView[] },
	steamIds: readonly string[]
): ServersNow {
	const all = regionAggregates(views).find((r) => r.region === "ALL");
	const playing = statusKnown ? (all?.players ?? 0) : null;
	return {
		online: Math.max(new Set(steamIds).size, playing ?? 0),
		playing,
	};
}

/** The counts of the list just read (Global's members are "online"). */
export const serversNow = async (list: {
	statusKnown: boolean;
	views: ServerView[];
}): Promise<ServersNow> =>
	countNow(list, await channelMemberIds(GLOBAL_CHAT_CHANNEL));

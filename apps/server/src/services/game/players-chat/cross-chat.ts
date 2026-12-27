// Cross-server chat (titantf/titan#813): which in-game lines go to every titan
// server. A public line offered with `crossChat` goes everywhere, like a `!gc`
// line, unless one of these says no:
// - the `crossServerChat` flag is off (admins switch it on /admin/flags);
// - it is team chat or a command ("!cmd", "/cmd");
// - it waited longer than CROSS_CHAT_STALE_MS (the API was unreachable): old
//   lines are kept for the history, not replayed to every server;
// - the player has a ban for every server (the website's ban rule);
// - staff gagged, muted or silenced them on any server in the last hour and
//   nobody took it back since (chat/network-gags.ts);
// - they sent more than CROSS_CHAT_MAX relayed lines in CROSS_CHAT_WINDOW_MS.
// The wait and the last three also hold for `!gc`. A refused line is still stored, as a
// local line of its own server.
import { hitMongo } from "../../../lib/rate-limit";
import { isNetworkGagged } from "../../chat/network-gags";
import { getActiveBan } from "../../core/bans";
import { isFlagEnabled } from "../../core/flags";

/** The most lines one player sends to every server within the window. */
export const CROSS_CHAT_MAX = 5;
export const CROSS_CHAT_WINDOW_MS = 10_000;
/** A line older than this when it arrives stays local. */
export const CROSS_CHAT_STALE_MS = 60_000;

const COMMAND_RE = /^\s*[!/]/;

export interface PublicLine {
	message: string;
	occurredAt: Date;
	teamOnly: boolean;
}

/** Whether a line waited too long to be news on the other servers. */
const isStale = (line: { occurredAt: Date }, now: Date): boolean =>
	now.getTime() - line.occurredAt.getTime() > CROSS_CHAT_STALE_MS;

/** Whether a public line may leave its server at all (the player aside). */
export const isCrossChatLine = (line: PublicLine, now = new Date()): boolean =>
	!(line.teamOnly || COMMAND_RE.test(line.message) || isStale(line, now));

/** Whether the player may speak on every server now; counts the line when so. */
async function mayRelay(steamId: string, now: Date): Promise<boolean> {
	const [ban, gagged] = await Promise.all([
		getActiveBan(steamId, now),
		isNetworkGagged(steamId, now),
	]);
	if (ban || gagged) {
		return false;
	}
	const { count } = await hitMongo(
		`chat.relay.${steamId}`,
		CROSS_CHAT_WINDOW_MS
	);
	return count <= CROSS_CHAT_MAX;
}

/** Whether an in-game line goes to every server; else it stays local. */
export async function relaysEverywhere(
	steamId: string,
	line: PublicLine & { crossChat: boolean; global: boolean },
	now = new Date()
): Promise<boolean> {
	const wanted =
		(line.global && !isStale(line, now)) ||
		(line.crossChat &&
			isCrossChatLine(line, now) &&
			(await isFlagEnabled("crossServerChat")));
	return wanted && (await mayRelay(steamId, now));
}

// A server is ready for players who wait for one (titantf/titan#2202): who is
// on one of our servers gets a notice there. The plugin shows it with a key to
// go; nobody is moved without pressing it. The website, the bell and push have
// their own notices.
import {
	type GamePartyReadyNotice,
	PARTY_READY_NOTICE,
} from "@hype/game-contract";

import { logEvent } from "../../../lib/request-log";
import { queuePlayerPush } from "../../game/core/player-push";

const CONNECT = "steam://connect/";

/** `host:port` of a steam://connect link; "" when it is none. */
export const addressOf = (connectUrl: string): string =>
	connectUrl.startsWith(CONNECT) ? connectUrl.slice(CONNECT.length) : "";

interface ReadyServer {
	connectUrl: string;
	map: string;
	name: string;
	/** SteamID64 of the people on it: they are there already. */
	playing: ReadonlySet<string>;
}

/**
 * Tells everybody of `going` who plays on a server of ours. A notice that
 * cannot be sent is no reason to stop: the place is theirs anyway.
 */
export async function tellReady(
	server: ReadyServer,
	going: readonly { steamId: string; title: string }[],
	until: Date,
	now: Date
): Promise<void> {
	const address = addressOf(server.connectUrl);
	const ttlMs = until.getTime() - now.getTime();
	if (!address || ttlMs <= 0) {
		return;
	}
	const told = await Promise.allSettled(
		going
			.filter(({ steamId }) => !server.playing.has(steamId))
			.map(({ steamId, title }) => {
				const data: GamePartyReadyNotice = {
					address,
					map: server.map,
					name: server.name,
					seconds: Math.round(ttlMs / 1000),
					title,
				};
				return queuePlayerPush(
					{
						hot: [],
						notice: { data, kind: PARTY_READY_NOTICE },
						steamId,
						ttlMs,
					},
					null,
					now
				);
			})
	);
	for (const one of told) {
		if (one.status === "rejected") {
			logEvent("warn", { action: "servers.ready_notice_failed" }, one.reason);
		}
	}
}

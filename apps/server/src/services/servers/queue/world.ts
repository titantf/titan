// The server queue (#510): the servers a waiting player can go to, from the
// same live state the website's server list shows.
import { seedingTarget } from "@hype/contracts/servers-limits";

import { buildHopList } from "../../game/server-admin/hop";
import { getServerViews } from "../live";
import { ownSteamIds } from "../live-state/read";
import { loadLive } from "../live-state/store";
import type { QueueServer } from "./rules";

/** The most players one of these servers holds; no limit while none is up. */
export async function mostSeats(serverIds: readonly string[]): Promise<number> {
	const live = await loadLive();
	const seats = serverIds.flatMap((id) => live.get(id)?.slots ?? []);
	return seats.length > 0 ? Math.max(...seats) : Number.POSITIVE_INFINITY;
}

/** Every listed server that is up and has no password, by id. */
export async function loadQueueServers(
	now: Date
): Promise<Map<string, QueueServer>> {
	const [{ views }, live] = await Promise.all([
		getServerViews(now.getTime(), false),
		loadLive(),
	]);
	const names = new Map(
		buildHopList(views, "").servers.map((s) => [s.id, s.name])
	);
	const servers = new Map<string, QueueServer>();
	for (const { connectUrl, serverId, state } of views) {
		const doc = live.get(serverId);
		if (!(state && doc) || state.locked) {
			continue;
		}
		const own = ownSteamIds(doc, now);
		servers.set(serverId, {
			complete: own.complete,
			connectUrl,
			free:
				state.slots - state.players - state.connecting - (state.reserved ?? 0),
			id: serverId,
			map: state.mapName,
			name: names.get(serverId) ?? state.hostname,
			need: seedingTarget(state.map),
			packed: state.players >= state.slots,
			people: state.players,
			playing: new Set(own.steamIds),
		});
	}
	return servers;
}

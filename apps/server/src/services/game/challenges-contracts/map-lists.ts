// A server began a new map: the players on it get their challenge list again
// (titantf/titan#727). Their game asks for it as soon as they load, often
// before the website knows of the new map, and then holds the tasks picked for
// the map before until something else changes (./session-map.ts).
import { GamePresenceModel } from "@hype/db";

import type { LiveState } from "../../servers/live-state/types";
import { logGameError } from "../core/log";
import { bulkBumpRevs, revFromDate } from "../core/revs";

/** After a write of the live state; never fails it. */
export async function refreshMapLists(
	before: LiveState,
	after: LiveState,
	now: Date
): Promise<void> {
	if (!after.mapSince || after.map === before.map) {
		return;
	}
	try {
		const here = await GamePresenceModel.distinct("steamId", {
			endedAt: null,
			serverId: after.serverId,
		});
		const rev = revFromDate(now);
		await bulkBumpRevs(
			new Map(here.map((steamId) => [steamId, new Map([["challenges", rev]])]))
		);
	} catch (error) {
		logGameError("[game] challenge lists of a new map failed", error);
	}
}

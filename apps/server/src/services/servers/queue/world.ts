// The server queue (#510): the servers a waiting player can go to, from the
// same live state the website's server list shows.
import { seedingTarget } from "@hype/contracts/servers-limits";
import { type mongoose, ProfileModel, UserModel } from "@hype/db";

import { hasPlus } from "../../core/badges";
import { buildHopList } from "../../game/server-admin/hop";
import { challengePlaces, stillComing } from "../kept-seats";
import { getServerViews, type ServerView } from "../live";
import { ownSteamIds } from "../live-state/read";
import { loadLive } from "../live-state/store";
import type { QueueServer } from "./rules";

/**
 * The most players one of these servers takes from the queue, which gives out
 * no Titan+ seats; no limit while none is up.
 */
export async function mostSeats(serverIds: readonly string[]): Promise<number> {
	const live = await loadLive();
	const seats = serverIds.flatMap((id) => {
		const doc = live.get(id);
		return doc ? doc.slots - (doc.reserved ?? 0) : [];
	});
	return seats.length > 0 ? Math.max(...seats) : Number.POSITIVE_INFINITY;
}

/** Titan+ or staff: the server lets them have its kept seats (#1479). */
export async function takesPlusSeat(
	userId: mongoose.Types.ObjectId,
	now: Date
): Promise<boolean> {
	const [profile, user] = await Promise.all([
		ProfileModel.findOne({ userId }).select("plusUntil").lean(),
		UserModel.findById(userId).select("role").lean(),
	]);
	return hasPlus(profile?.plusUntil, user?.role, {
		now,
		staffImpliesPlus: true,
	});
}

/** The live state of every server, as `loadLive` reads it. */
type Live = Awaited<ReturnType<typeof loadLive>>;

/**
 * Every listed server that is up and has no password, by id, with the views
 * they came from. `loaded`: the live state, when the caller has it already.
 */
export async function loadQueueWorld(
	now: Date,
	loaded?: Live
): Promise<{ servers: Map<string, QueueServer>; views: ServerView[] }> {
	const [{ views }, live, places] = await Promise.all([
		getServerViews(now.getTime(), false),
		loaded ?? loadLive(),
		challengePlaces(now),
	]);
	const names = new Map(
		buildHopList(views, "").servers.map((s) => [s.id, s.name])
	);
	const servers = new Map<string, QueueServer>();
	for (const { connectUrl, serverId, state, tags } of views) {
		const doc = live.get(serverId);
		if (!(state && doc) || state.locked) {
			continue;
		}
		const own = ownSteamIds(doc, now);
		const playing = new Set(own.steamIds);
		const coming = stillComing(places, serverId, playing);
		servers.set(serverId, {
			complete: own.complete,
			connecting: state.connecting,
			connectUrl,
			free:
				state.slots - state.players - state.connecting - (state.reserved ?? 0),
			held: coming.some(({ held }) => held),
			id: serverId,
			kept: coming.length,
			map: state.mapName,
			name: names.get(serverId) ?? state.hostname,
			need: seedingTarget(state.map, tags),
			packed: state.players >= state.slots,
			people: state.players,
			playing,
			plusOnly: state.players >= state.slots - (state.reserved ?? 0),
		});
	}
	return { servers, views };
}

/** Every listed server that is up and has no password, by id. */
export const loadQueueServers = async (
	now: Date
): Promise<Map<string, QueueServer>> => (await loadQueueWorld(now)).servers;

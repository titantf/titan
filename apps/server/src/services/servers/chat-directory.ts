// Implements the chat package's server adapter (services/chat/servers.ts)
// with the live server state and the registry.
import { GamePresenceModel, GameServerModel, ServerLiveModel } from "@hype/db";
import { LIMITS } from "@hype/game-contract";
import { serverPlaceCode } from "@hype/game-contract/server-places";

import {
	type ChatServerDirectory,
	registerChatServerDirectory,
} from "../chat/servers";
import { serverRegion } from "./format";
import { getLivePings, shownCountryId } from "./live";
import { ownSteamIds } from "./live-state/read";
import { loadLive } from "./live-state/store";

/**
 * Open game sessions heard from recently (the presence sweep closes the
 * silent ones after the same time). A session whose end never arrived (a
 * crash, a lost event) stays open that long, so sessions only speak for a
 * server whose own player list is not known (`playersIn`).
 */
const liveSessionFilter = (now: Date) => ({
	endedAt: null,
	lastSeenAt: {
		$gte: new Date(now.getTime() - LIMITS.presenceSweepSeconds * 1000),
	},
});

export const chatServerDirectoryImpl: ChatServerDirectory = {
	async listServers() {
		const nodes = await GameServerModel.find({ enabled: true })
			.select("address countryId flagId region")
			.lean();
		const pings = await getLivePings(
			Date.now(),
			nodes.map((n) => n._id)
		);
		const byServer = new Map(pings.map((p) => [String(p.serverId), p]));
		return nodes.map((n) => {
			const p = byServer.get(String(n._id));
			return {
				connecting: p?.connecting ?? 0,
				countryId: shownCountryId(n),
				flagId: n.flagId,
				hostname: p?.hostname ?? "",
				ip: n.address,
				map: p?.map ?? "",
				online: Boolean(p),
				players: p?.players ?? 0,
				regionId: serverRegion(n),
				slots: p?.slots ?? 0,
			};
		});
	},
	async playersIn(ip) {
		const nodes = await GameServerModel.find(ip ? { address: ip } : {})
			.select("_id")
			.lean();
		if (nodes.length === 0) {
			return [];
		}
		const serverIds = nodes.map((n) => n._id);
		const now = new Date();
		// A server's own list is who is on it now: an open session never adds
		// anyone to it (#1456). A server whose list is missing or late still
		// shows who plays on it, by its open sessions.
		const docs = await loadLive(serverIds);
		const present = new Set<string>();
		const unsure: typeof serverIds = [];
		for (const serverId of serverIds) {
			const doc = docs.get(String(serverId));
			const own = doc ? ownSteamIds(doc, now) : null;
			for (const steamId of own?.steamIds ?? []) {
				present.add(steamId);
			}
			if (!own?.complete) {
				unsure.push(serverId);
			}
		}
		if (unsure.length > 0) {
			const sessions = await GamePresenceModel.distinct("steamId", {
				...liveSessionFilter(now),
				serverId: { $in: unsure },
			});
			for (const steamId of sessions) {
				present.add(String(steamId));
			}
		}
		return [...present];
	},
	async serverNames() {
		const nodes = await GameServerModel.find({})
			.select("address alias countryId region")
			.lean();
		const live = await ServerLiveModel.find({
			serverId: { $in: nodes.map((n) => n._id) },
		})
			.select("serverId hostname")
			.lean();
		const hostOf = new Map(
			live.map((l) => [String(l.serverId), l.hostname ?? ""])
		);
		return nodes.map((n) => ({
			alias: n.alias ?? "",
			hostname: hostOf.get(String(n._id)) ?? "",
			ip: n.address,
			place: serverPlaceCode({
				countryId: n.countryId,
				region: serverRegion(n),
			}),
		}));
	},
};

/** Called once when the servers routes are loaded. */
export function registerServersChatDirectory(): void {
	registerChatServerDirectory(chatServerDirectoryImpl);
}

// Implements the chat package's server adapter (services/chat/servers.ts)
// with the live server state, connect/disconnect logs and the registry.
import {
	GameServerModel,
	ServerConnectModel,
	ServerDisconnectModel,
} from "@hype/db";

import {
	type ChatPresenceEvent,
	type ChatServerDirectory,
	registerChatServerDirectory,
} from "../chat/servers";
import { serverRegion } from "./format";
import { getLivePings } from "./live";
import { liveSteamIds } from "./live-state/read";

/** The fields of a connect / disconnect row the chat shows. */
interface PresenceRow {
	_id: unknown;
	createdAt?: Date;
	hostname?: string;
	ip?: string;
	server?: string;
	steamId?: string;
}

const joinEvent = (row: PresenceRow): ChatPresenceEvent => ({
	at: row.createdAt ?? new Date(),
	id: `c:${String(row._id)}`,
	kind: "join",
	serverIp: row.ip ?? "",
	serverName: row.server ?? "",
	steamId: String(row.steamId),
});

const leaveEvent = (row: PresenceRow): ChatPresenceEvent => ({
	at: row.createdAt ?? new Date(),
	id: `d:${String(row._id)}`,
	kind: "leave",
	serverIp: row.ip ?? "",
	serverName: row.hostname || row.server || "",
	steamId: String(row.steamId),
});

/** A change-stream document as an event (null without a player). */
const fromInsert =
	(toEvent: (row: PresenceRow) => ChatPresenceEvent) =>
	(doc: Record<string, unknown>): ChatPresenceEvent | null =>
		doc.steamId ? toEvent(doc as unknown as PresenceRow) : null;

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
				countryId: n.countryId,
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
		const ids = await liveSteamIds(
			new Date(),
			nodes.map((n) => n._id)
		);
		return [...ids];
	},
	async presenceEvents(ip, { after, limit }) {
		const filter = {
			createdAt: { $gt: after },
			...(ip ? { ip } : {}),
		};
		const [joins, leaves] = await Promise.all([
			ServerConnectModel.find(filter)
				.sort({ createdAt: 1 })
				.limit(limit)
				.lean(),
			ServerDisconnectModel.find(filter)
				.sort({ createdAt: 1 })
				.limit(limit)
				.lean(),
		]);
		const events: ChatPresenceEvent[] = [
			...joins.map(joinEvent),
			...leaves.map(leaveEvent),
		];
		return events
			.sort((a, b) => a.at.getTime() - b.at.getTime())
			.slice(0, limit);
	},
	presenceSources: () => [
		{
			collection: ServerConnectModel.collection.collectionName,
			toEvent: fromInsert(joinEvent),
		},
		{
			collection: ServerDisconnectModel.collection.collectionName,
			toEvent: fromInsert(leaveEvent),
		},
	],
};

/** Called once when the servers routes are loaded. */
export function registerServersChatDirectory(): void {
	registerChatServerDirectory(chatServerDirectoryImpl);
}

// Servers, maps and guilds for the tests of the pet stadiums (#3613).
import {
	GamePresenceModel,
	GameServerModel,
	GuildMemberModel,
	GuildModel,
	MapPoolModel,
	MapPoolServerModel,
	type mongoose,
} from "@hype/db";

import { seedLive } from "../../servers/live-state/testing";
import { ROTATIONS_CACHE } from "../../servers/rotations";
import { clearCache } from "../../stats/cache";
import type { Player } from "../history-test-helpers";

type ObjectId = mongoose.Types.ObjectId;

let count = 0;

/** One of our servers with these maps in its rotation. */
export async function openServer(
	maps: readonly string[],
	fields: { enabled?: boolean; region?: string; tags?: string[] } = {}
): Promise<ObjectId> {
	count += 1;
	const server = await GameServerModel.create({
		address: `10.36.13.${count % 250}:27015`,
		enabled: true,
		trust: "official",
		...fields,
	});
	const pool = await MapPoolModel.create({
		maps: maps.map((map) => ({ group: "Payload", map })),
		name: `Stadium pool ${count}`,
	});
	await MapPoolServerModel.create({
		poolId: pool._id,
		readPoolId: pool._id,
		serverId: server._id,
	});
	clearCache(ROTATIONS_CACHE);
	return server._id;
}

/** These players are on the server now, and it plays `map`. */
export async function playOn(
	serverId: ObjectId,
	map: string,
	players: readonly Player[],
	now: Date
): Promise<void> {
	await GamePresenceModel.deleteMany({ serverId });
	await GamePresenceModel.create(
		players.map(({ name, steamId, userId }) => ({
			installId: `install-${serverId}`,
			lastSeenAt: now,
			map,
			name,
			serverId,
			sessionId: `${serverId}-${steamId}`,
			startedAt: now,
			steamId,
			userId,
		}))
	);
	await seedLive(
		serverId,
		{
			hostname: "titan.tf stadiums",
			map,
			playerList: players.map(({ name, steamId }) => ({
				class: 1,
				name,
				sessionTime: 60,
				steamId,
				team: 2,
			})),
			players: players.length,
			slots: 24,
		},
		now
	);
}

/** A guild of these players; the first one owns it. */
export async function makeGuild(tag: string, players: readonly Player[]) {
	const [owner] = players;
	if (!owner) {
		throw new Error("a guild needs an owner");
	}
	const name = `Guild ${tag}`;
	const guild = await GuildModel.create({
		color: "#3b82f6",
		description: "",
		emblem: "shield",
		joinMode: "open",
		memberCount: players.length,
		name,
		nameKey: name.toLowerCase(),
		nameLookKey: name.toLowerCase().replaceAll(" ", ""),
		ownerId: owner.userId,
		tag,
		tagLookKey: tag.toLowerCase(),
	});
	await GuildMemberModel.create(
		players.map((player) => ({
			guildId: guild._id,
			rank: player === owner ? ("owner" as const) : ("member" as const),
			steamId: player.steamId,
			userId: player.userId,
		}))
	);
	return guild;
}

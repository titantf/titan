// A player's own guild in game (#1936), for `!guild`: the guild and this
// week's contracts as on its website page, and the members who play on our
// servers now. A member with a private profile is left out, so nobody sees
// where they play. The route has already checked that the player is on the
// calling server.
import { GUILD_CONTRACT_TAKES_MAX } from "@hype/contracts/guild-picks-rules";
import { GuildMemberModel, ProfileModel } from "@hype/db";
import type {
	GameGuildContract,
	GameGuildMate,
	GameGuildResponse,
	HopServer,
} from "@hype/game-contract";

import { guildContractWeek } from "../../guilds/contracts";
import { getMyGuilds } from "../../guilds/read";
import { getLivePings, getServerViews } from "../../servers/live";
import { buildHopList, isJoinable } from "../server-admin/hop";
import { listGuildInvites } from "./guild-invites";
import { stripGameMarkup } from "./util";

/** Longest name of a member, guild or contract, in characters. */
const NAME_MAX = 64;

/** The other members on one of our listed servers, without private profiles. */
async function matesPlaying(
	userId: string,
	callerId: string,
	now: Date
): Promise<GameGuildMate[]> {
	const mine = await GuildMemberModel.findOne({ userId })
		.select({ guildId: 1 })
		.lean();
	if (!mine) {
		return [];
	}
	const members = await GuildMemberModel.find({
		guildId: mine.guildId,
		userId: { $ne: userId },
	})
		.select({ userId: 1 })
		.lean();
	const [profiles, pings, { views }] = await Promise.all([
		ProfileModel.find({
			"settings.privateProfile": { $ne: true },
			userId: { $in: members.map((m) => m.userId) },
		})
			.select({ name: 1, steamId: 1 })
			.lean(),
		getLivePings(now.getTime()),
		getServerViews(now.getTime(), false),
	]);
	const servers = new Map(
		buildHopList(views, callerId)
			.servers.filter((s) => s.online)
			.map((s) => [s.id, s])
	);
	const serverOf = new Map<string, HopServer>();
	for (const ping of pings) {
		const server = servers.get(String(ping.serverId));
		for (const { steamId } of server ? ping.playerList : []) {
			if (server && steamId) {
				serverOf.set(steamId, server);
			}
		}
	}
	const mates = profiles.flatMap(({ name, steamId }) => {
		const server = serverOf.get(steamId);
		return server
			? [{ name: stripGameMarkup(name || steamId, NAME_MAX), server }]
			: [];
	});
	const order = (server: HopServer) => (isJoinable(server) ? 0 : 1);
	return mates
		.sort(
			(a, b) =>
				order(a.server) - order(b.server) || a.name.localeCompare(b.name)
		)
		.map(({ name, server }) => ({
			full: server.full,
			here: server.here,
			locked: server.locked,
			map: server.map,
			name,
			players: server.players,
			serverId: server.id,
			serverName: stripGameMarkup(server.name, NAME_MAX),
			slots: server.slots,
		}));
}

/** This week's picked contracts, the pinned one first. */
async function contractsOf(
	tag: string,
	userId: string,
	now: Date
): Promise<GameGuildContract[]> {
	const { contracts } = await guildContractWeek(
		tag,
		{ id: userId },
		now.getTime()
	);
	return contracts
		.map(({ completed, goal, name, pinned, progress, run }) => ({
			completed,
			goal,
			name: stripGameMarkup(name, NAME_MAX),
			pinned,
			progress,
			taken: Math.min(run?.taken ?? 0, GUILD_CONTRACT_TAKES_MAX),
			takesMax: GUILD_CONTRACT_TAKES_MAX,
		}))
		.sort((a, b) => Number(b.pinned) - Number(a.pinned));
}

/** The player's guild as seen from server `callerId`, or their open invites. */
export async function gameGuild(
	steamId: string,
	callerId: string,
	now = new Date()
): Promise<GameGuildResponse> {
	const profile = await ProfileModel.findOne({ steamId })
		.select({ userId: 1 })
		.lean();
	const userId = profile?.userId ? String(profile.userId) : null;
	const membership = userId ? (await getMyGuilds(userId)).membership : null;
	if (!(userId && membership)) {
		return {
			contracts: [],
			guild: null,
			invites: await listGuildInvites(steamId, now),
			playing: [],
		};
	}
	const { name, tag } = membership.guild;
	const [contracts, playing] = await Promise.all([
		contractsOf(tag, userId, now),
		matesPlaying(userId, callerId, now),
	]);
	return {
		contracts,
		guild: { name: stripGameMarkup(name, NAME_MAX), tag },
		invites: [],
		playing,
	};
}

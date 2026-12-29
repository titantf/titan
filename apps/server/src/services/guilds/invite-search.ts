// GET /api/guilds/:tag/invite-search (officers, owner; issue #688): find a
// player to invite by name or SteamID, or, with an empty query, the people
// the officer knows and the players online now (#1056). Matches and
// suggestions are ranked like every player picker
// (services/social/player-suggestions.ts). Each result says whether an invite
// can go out (free), one is already open, or the player is in a guild.
// Sending stays POST /:tag/invites with its anti-spam rules (./invites).
import type {
	GuildInviteCandidate,
	GuildInviteSearch,
} from "@hype/contracts/guild-social";
import { GuildMemberModel, GuildPendingModel } from "@hype/db";
import { tryToSteamId64 } from "@hype/db/lib/steamid";

import {
	matchingUserIds,
	type RankedPlayers,
	rankMatches,
	suggestPlayers,
} from "../social/player-suggestions";
import {
	type GuildActor,
	loadGuildByTag,
	type ObjectId,
	openPending,
	requireRank,
} from "./guards";

/** Results per answer. */
const SEARCH_LIMIT = 8;
/** Suggestions for the empty query. */
const SUGGESTED_LIMIT = 20;
/** Shortest name query (same as the gift recipient search). */
const MIN_QUERY = 3;

async function rankedFor(
	actorId: string,
	q: string
): Promise<{ ranked: RankedPlayers; source: GuildInviteSearch["source"] }> {
	if (!q) {
		return {
			ranked: await suggestPlayers(actorId, SUGGESTED_LIMIT),
			source: "suggested",
		};
	}
	if (!tryToSteamId64(q) && q.length < MIN_QUERY) {
		return { ranked: { profiles: [], signals: new Map() }, source: "search" };
	}
	const ranked = await rankMatches(
		actorId,
		q,
		await matchingUserIds(q, SEARCH_LIMIT + 1),
		SEARCH_LIMIT + 1
	);
	return { ranked, source: "search" };
}

export async function searchGuildInvitees(
	actor: GuildActor,
	tag: string,
	query: string
): Promise<GuildInviteSearch> {
	const guild = await loadGuildByTag(tag);
	await requireRank(guild, actor.id, "invite");
	const { ranked, source } = await rankedFor(actor.id, query.trim());
	const others = ranked.profiles.filter((r) => String(r.userId) !== actor.id);
	const ids = others.map((r) => String(r.userId));
	const [members, invited] = await Promise.all([
		GuildMemberModel.find({ userId: { $in: ids } }, "userId guildId").lean<
			{ guildId: ObjectId; userId: ObjectId }[]
		>(),
		GuildPendingModel.find(
			{
				guildId: guild._id,
				kind: "invite",
				userId: { $in: ids },
				...openPending(new Date()),
			},
			"userId"
		).lean<{ userId: ObjectId }[]>(),
	]);
	const inGuild = new Set(members.map((m) => String(m.userId)));
	const ownIds = new Set(
		members
			.filter((m) => String(m.guildId) === String(guild._id))
			.map((m) => String(m.userId))
	);
	const pending = new Set(invited.map((p) => String(p.userId)));
	const status = (id: string): GuildInviteCandidate["status"] => {
		if (inGuild.has(id)) {
			return "in_guild";
		}
		return pending.has(id) ? "invited" : "free";
	};
	const items = others
		.map((r) => {
			const signal = ranked.signals.get(String(r.userId));
			return {
				avatar: r.avatar ?? "",
				...(signal?.away ? { away: true } : {}),
				name: r.name || r.steamId,
				online: signal?.online ?? false,
				...(signal?.reason ? { reason: signal.reason } : {}),
				status: status(String(r.userId)),
				steamId: r.steamId,
				userId: String(r.userId),
			};
		})
		// Suggestions: never the guild's own members; the ones who can still
		// be invited first.
		.filter((c) => source === "search" || !ownIds.has(c.userId))
		.sort((a, b) =>
			source === "suggested"
				? Number(a.status !== "free") - Number(b.status !== "free")
				: 0
		)
		.slice(0, source === "suggested" ? SUGGESTED_LIMIT : SEARCH_LIMIT);
	return { items, source };
}

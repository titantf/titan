// What is new in a player's guild (#1869): the contracts it picked for this
// week, and what the others wrote on its page. Someone who just joined sees
// this week's contracts as new, not the posts from before.
import { weekStart } from "@hype/contracts/guilds-week";
import { NEWS_LIMITS } from "@hype/contracts/whats-new";
import {
	DELETED,
	GuildContractWeekModel,
	GuildMemberModel,
	type mongoose,
	PostModel,
	WITH_GUILD_ONLY,
} from "@hype/db";

import { blockedIdsOf } from "../social/block-checks";
import { NEWS_START, type NewList } from "./lists";
import { type NewsPlayer, userObjectId } from "./player-lists";

type Id = mongoose.Types.ObjectId;

const latest = (...dates: Date[]) =>
	new Date(Math.max(...dates.map((date) => date.getTime())));

const membership = (player: NewsPlayer) =>
	GuildMemberModel.findOne(
		{ userId: userObjectId(player.id) },
		{ guildId: 1, joinedAt: 1 }
	).lean<{ guildId: Id; joinedAt: Date } | null>();

/** Picks of this week from before the counters existed are still to be seen. */
const FIRST_PICK = new Date(NEWS_START.getTime() + 1);

/** The contracts the player's guild has this week. */
export async function newGuildContracts(player: NewsPlayer): Promise<NewList> {
	const asOf = new Date();
	const member = await membership(player);
	if (!member) {
		return { asOf, items: [] };
	}
	const week = await GuildContractWeekModel.findOne(
		{
			guildId: member.guildId,
			weekStart: new Date(weekStart(asOf.getTime())),
		},
		{ picks: 1 }
	).lean<{ picks: { contractId: Id; pickedAt: Date }[] } | null>();
	return {
		asOf,
		items: (week?.picks ?? []).map(({ contractId, pickedAt }) => ({
			at: latest(pickedAt, member.joinedAt, FIRST_PICK),
			id: String(contractId),
		})),
	};
}

/**
 * What others wrote on the guild's page, for members only or for everyone.
 * The page leaves out players this one blocked, so they count for nothing.
 */
export async function newGuildPosts(
	player: NewsPlayer,
	since: Date
): Promise<NewList> {
	const asOf = new Date();
	const member = await membership(player);
	if (!member) {
		return { asOf, items: [] };
	}
	const blocked = await blockedIdsOf(player.id);
	const rows = await PostModel.find(
		{
			authorId: { $nin: [userObjectId(player.id), ...blocked] },
			createdAt: { $gt: latest(since, member.joinedAt), $lte: asOf },
			deleted: DELETED.visible,
			guildId: member.guildId,
		},
		{ createdAt: 1 },
		WITH_GUILD_ONLY
	)
		.sort({ createdAt: -1 })
		.limit(NEWS_LIMITS.ids)
		.lean<{ _id: Id; createdAt: Date }[]>();
	return {
		asOf,
		items: rows.map((row) => ({ at: row.createdAt, id: String(row._id) })),
	};
}

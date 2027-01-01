// What waits for one player until they do it (#1869): the daily and weekly
// rewards, guild invites, join requests an officer can answer, and trade posts
// about to end. Guilds also count the week that ended. Reads only the player's own (or their guild's)
// rows.
import { type GuildRank, guildCan } from "@hype/contracts/guilds-limits";
import { WEEK_MS, weekStart } from "@hype/contracts/guilds-week";
import {
	NEWS_LIMITS,
	type NewsTodo,
	type NewsTodoKind,
} from "@hype/contracts/whats-new";
import {
	GuildContractWeekModel,
	GuildMemberModel,
	GuildPendingModel,
	type mongoose,
	ProfileModel,
	TradePostModel,
	WITH_GUILD_ONLY,
} from "@hype/db";
import { WEEKLY_REWARD_TIERS } from "@hype/game-contract";

import { secondsSince, weeklyClaims } from "../game/players-chat/playtime";
import {
	DAILY_COOLDOWN_MS,
	type DailyProfileLike,
	dailyStatus,
} from "../progression/dailies";
import type { NewList } from "./lists";
import { type NewsPlayer, newOnOutpost, userObjectId } from "./player-lists";

type Id = mongoose.Types.ObjectId;

/** The daily reward of a new account is not news on its first day. */
const isNewAccount = ({ createdAt }: NewsPlayer, now: Date) =>
	createdAt
		? now.getTime() - new Date(createdAt).getTime() < DAILY_COOLDOWN_MS
		: false;

interface RewardProfile extends DailyProfileLike {
	steamId?: string;
	weekly?: Record<string, unknown> | null;
}

async function weeklyRewards(
	{ steamId, weekly }: RewardProfile,
	now: Date
): Promise<NewsTodo[]> {
	const claimed = weeklyClaims(weekly, now);
	const open = WEEKLY_REWARD_TIERS.filter((tier) => !claimed[tier.key]);
	if (!steamId || open.length === 0) {
		return [];
	}
	const played = await secondsSince(steamId, now, 7);
	return open
		.filter((tier) => played >= tier.hours * 3600)
		.map((tier) => ({ id: tier.key, kind: "weekly-reward" }));
}

/** Rewards of /dailies with a Claim button; the other tasks pay by themselves. */
export async function dailyRewards(player: NewsPlayer): Promise<NewList> {
	const asOf = new Date();
	const profile = await ProfileModel.findOne(
		{ userId: userObjectId(player.id) },
		{ activityStreak: 1, daily: 1, steamId: 1, weekly: 1 }
	).lean<RewardProfile | null>();
	if (!profile || isNewAccount(player, asOf)) {
		return { asOf, items: [] };
	}
	const visit = dailyStatus(profile, asOf).some(
		(task) => task.key === "visit" && task.available
	);
	return {
		asOf,
		items: [],
		todo: [
			...(visit ? [{ id: "visit", kind: "daily-reward" } as const] : []),
			...(await weeklyRewards(profile, asOf)),
		],
	};
}

/** Open invites or join requests, newest first; lapsed ones wait for no one. */
async function pending(
	filter: { guildId: Id; kind: "request" } | { kind: "invite"; userId: Id },
	kind: NewsTodoKind,
	now: Date
): Promise<NewsTodo[]> {
	const rows = await GuildPendingModel.find(
		{ ...filter, expiresAt: { $gt: now } },
		{ _id: 1 }
	)
		.sort({ createdAt: -1 })
		.limit(NEWS_LIMITS.ids)
		.lean<{ _id: Id }[]>();
	return rows.map((row) => ({ id: String(row._id), kind }));
}

/**
 * Without a guild: the invites. In one: the join requests an officer can
 * answer, and last week's results, new to those who were in it.
 */
export async function guildNews(
	player: NewsPlayer,
	since: Date
): Promise<NewList> {
	const asOf = new Date();
	const userId = userObjectId(player.id);
	const member = await GuildMemberModel.findOne(
		{ userId },
		{ guildId: 1, joinedAt: 1, rank: 1 }
	).lean<{ guildId: Id; joinedAt: Date; rank: GuildRank } | null>();
	if (!member) {
		return {
			asOf,
			items: [],
			todo: await pending({ kind: "invite", userId }, "guild-invite", asOf),
		};
	}
	const { guildId, joinedAt, rank } = member;
	const [requests, week] = await Promise.all([
		guildCan(rank, "requests")
			? pending({ guildId, kind: "request" }, "guild-request", asOf)
			: [],
		GuildContractWeekModel.findOne(
			{
				closedAt: { $gt: since > joinedAt ? since : joinedAt, $lte: asOf },
				guildId,
				weekStart: new Date(weekStart(asOf.getTime()) - WEEK_MS),
			},
			{ closedAt: 1 }
		).lean<{ _id: Id; closedAt: Date } | null>(),
	]);
	return {
		asOf,
		items: week ? [{ at: week.closedAt, id: String(week._id) }] : [],
		todo: requests,
	};
}

/** How long before its end a trade post asks for a bump. */
const POST_ENDS_SOON_MS = 2 * 86_400_000;

/** Comments on your trades, and your trade posts that end without a bump. */
export async function outpostNews(
	player: NewsPlayer,
	since: Date
): Promise<NewList> {
	const now = Date.now();
	const [comments, ending] = await Promise.all([
		newOnOutpost(player, since),
		TradePostModel.find(
			{
				expiresAt: {
					$gt: new Date(now),
					$lte: new Date(now + POST_ENDS_SOON_MS),
				},
				status: "open",
				userId: userObjectId(player.id),
			},
			{ _id: 1 },
			WITH_GUILD_ONLY
		).lean<{ _id: Id }[]>(),
	]);
	return {
		...comments,
		todo: ending.map((post) => ({ id: String(post._id), kind: "post-ending" })),
	};
}

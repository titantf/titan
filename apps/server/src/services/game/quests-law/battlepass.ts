// Battle pass (legacy `titan/item/battlepass/*`): the active campaign, the
// `battlepass` snapshot section, the reward kernel's `battlepassXp` handler
// (level-up loop + level reward items, all inside the event transaction) and
// the `GET /battlepass/:campaign` reward track.
//
// The legacy purchase (5 000 gems, dead code: never registered and never
// charged) is not ported; progress documents are created lazily on the first
// battle-pass XP grant, so every player progresses the active campaign.
import {
	BattlepassProgressModel,
	BattlepassRewardModel,
	CampaignModel,
	ItemHistoryModel,
	type mongoose,
	StoreItemModel,
} from "@hype/db";
import {
	BATTLEPASS,
	type BattlepassSection,
	BattlepassSectionSchema,
	type BattlepassTrack,
} from "@hype/game-contract";

import { getBattlepass } from "../../progression/battlepass";
import { shareBattlepassDone } from "../../social/moment-events";
import { GameRejection } from "../core/errors";
import type { EventCtx } from "../core/registry";
import type { Reward, RewardHandler } from "../core/rewards";
import type { ClientSession, ObjectId } from "../core/types";

type Id = ObjectId | string;

export interface ActiveCampaign {
	_id: mongoose.Types.ObjectId;
	endsAt: Date;
	maxLevel: number;
	name: string;
	/** Set on a season's own pass (../../progression/seasons/pass.ts). */
	seasonNumber?: number | null;
	slug: string;
	startsAt: Date;
}

const unix = (d: Date) => Math.floor(d.getTime() / 1000);

/** Highest rewarded level of a campaign (legacy MAXLEVEL 101 when the track is empty). */
async function maxLevelOf(
	campaignId: mongoose.Types.ObjectId,
	session?: ClientSession
): Promise<number> {
	const top = await BattlepassRewardModel.findOne(
		{ campaignId },
		{ level: 1 },
		{ session }
	)
		.sort({ level: -1 })
		.lean<{ level: number }>();
	return top?.level && top.level > 0 ? top.level : BATTLEPASS.defaultMaxLevel;
}

async function runningCampaign(
	at: Date,
	session?: ClientSession
): Promise<Omit<ActiveCampaign, "maxLevel"> | null> {
	return await CampaignModel.findOne(
		{ enabled: true, endsAt: { $gt: at }, startsAt: { $lte: at } },
		{ endsAt: 1, name: 1, seasonNumber: 1, slug: 1, startsAt: 1 },
		{ session }
	)
		.sort({ startsAt: -1, _id: -1 })
		.lean<Omit<ActiveCampaign, "maxLevel">>();
}

/** The running campaign at `at` (enabled, started, not ended; newest start wins). */
export async function activeCampaign(
	at: Date,
	session?: ClientSession
): Promise<ActiveCampaign | null> {
	const c = await runningCampaign(at, session);
	if (!c) {
		return null;
	}
	return { ...c, maxLevel: await maxLevelOf(c._id, session) };
}

export interface BattlepassStatus {
	campaign: ActiveCampaign | null;
	level: number;
	xp: number;
}

export async function battlepassStatus(
	userId: Id,
	at: Date,
	session?: ClientSession
): Promise<BattlepassStatus> {
	const c = await runningCampaign(at, session);
	if (!c) {
		return { campaign: null, level: 0, xp: 0 };
	}
	const progress = async () =>
		await BattlepassProgressModel.findOne(
			{ campaignId: c._id, userId },
			{ level: 1, xp: 1 },
			{ session }
		).lean<{ level?: number; xp?: number }>();
	// A transaction does one read at a time; without one both go at once (#3182).
	const [maxLevel, row] = session
		? [await maxLevelOf(c._id, session), await progress()]
		: await Promise.all([maxLevelOf(c._id), progress()]);
	return {
		campaign: { ...c, maxLevel },
		level: row?.level ?? 0,
		xp: row?.xp ?? 0,
	};
}

/** True while battle-pass XP still counts (an active campaign below its max level). */
export const battlepassOpen = (s: BattlepassStatus): boolean =>
	s.campaign !== null && s.level < s.campaign.maxLevel;

/** `battlepass` snapshot section. */
export async function loadBattlepassSection(
	userId: Id | null,
	now = new Date()
): Promise<BattlepassSection> {
	const status = userId
		? await battlepassStatus(userId, now)
		: {
				campaign: await activeCampaign(now),
				level: 0,
				xp: 0,
			};
	return BattlepassSectionSchema.parse({
		campaign: status.campaign
			? {
					endsAt: unix(status.campaign.endsAt),
					name: status.campaign.name,
					slug: status.campaign.slug,
				}
			: null,
		level: status.level,
		maxLevel: status.campaign?.maxLevel ?? 0,
		xp: status.xp,
		xpPerLevel: BATTLEPASS.xpPerLevel,
	});
}

export interface BattlepassGrantResult {
	/** False when the XP counts for nothing: no pass runs, or it is full. */
	applied: boolean;
	campaign: string | null;
	from: number;
	items: string[];
	level: number;
	xp: number;
}

interface LevelReward {
	itemId: ObjectId;
	level: number;
	returned?: boolean;
}

/**
 * `rewards` without the ones that came back to the pass and that this player
 * got from it before (#5054). The item history says so for good, also when
 * the copy was sold or used. Entries from before it kept what an item was
 * earned with (#1963) count when a game event gave the item as a reward.
 */
async function notGivenYet(
	ctx: EventCtx,
	campaign: ActiveCampaign,
	userId: ObjectId,
	rewards: LevelReward[]
): Promise<LevelReward[]> {
	const returned = rewards.filter((r) => r.returned).map((r) => r.itemId);
	if (returned.length === 0) {
		return rewards;
	}
	const given = await ItemHistoryModel.find(
		{
			$or: [
				{ "earned.id": campaign.slug, "earned.kind": "battlepass" },
				{
					earned: { $exists: false },
					origin: "reward",
					refType: "GameEvent",
				},
			],
			at: { $gte: campaign.startsAt },
			event: "created",
			itemId: { $in: returned },
			userIds: userId,
		},
		{ itemId: 1 },
		{ session: ctx.session }
	).lean<{ itemId: ObjectId }[]>();
	const had = new Set(given.map((entry) => String(entry.itemId)));
	return rewards.filter((r) => !(r.returned && had.has(String(r.itemId))));
}

/**
 * Reward kernel `battlepassXp` handler: adds XP to the active campaign and
 * runs the level-up loop (legacy `BattlePass_LevelUp`), granting each new
 * level's reward items through the kernel. Notice `battlepass.levelUp`.
 */
export const grantBattlepassXp: RewardHandler = async (
	ctx: EventCtx,
	{ reward, steamId, userId }
) => {
	const { amount } = reward as Extract<Reward, { kind: "battlepassXp" }>;
	if (
		!Number.isSafeInteger(amount) ||
		amount < 0 ||
		amount > BATTLEPASS.maxGrant
	) {
		throw new GameRejection("INVALID_REWARD", "Invalid battle-pass XP");
	}
	const campaign = await activeCampaign(ctx.occurredAt, ctx.session);
	if (!campaign || amount === 0) {
		return {
			applied: false,
			campaign: campaign?.slug ?? null,
			from: 0,
			items: [],
			level: 0,
			xp: 0,
		} satisfies BattlepassGrantResult;
	}
	const row = await BattlepassProgressModel.findOneAndUpdate(
		{ campaignId: campaign._id, userId },
		{
			$inc: { xp: amount },
			$set: { steamId },
			$setOnInsert: { level: 0, swords: 0 },
		},
		{ returnDocument: "after", session: ctx.session, upsert: true }
	).lean<{ _id: ObjectId; level: number; xp: number }>();
	if (!row) {
		throw new GameRejection("INTERNAL", "Battle pass progress not written");
	}
	const from = row.level;
	let { level, xp } = row;
	while (level < campaign.maxLevel && xp >= BATTLEPASS.xpPerLevel) {
		level += 1;
		xp -= BATTLEPASS.xpPerLevel;
	}
	if (level >= campaign.maxLevel) {
		// Maxed: keep the XP of the last level, never beyond one level.
		xp = Math.min(xp, BATTLEPASS.xpPerLevel);
	}
	const items: string[] = [];
	if (level !== from || xp !== row.xp) {
		await BattlepassProgressModel.updateOne(
			{ _id: row._id },
			{ $set: { level, xp } },
			{ session: ctx.session }
		);
	}
	if (level > from) {
		const reached = await BattlepassRewardModel.find(
			{ campaignId: campaign._id, level: { $gt: from, $lte: level } },
			{ itemId: 1, level: 1, returned: 1 },
			{ session: ctx.session }
		)
			.sort({ level: 1, _id: 1 })
			.lean<LevelReward[]>();
		const rewards = await notGivenYet(ctx, campaign, userId, reached);
		if (rewards.length > 0) {
			const summary = await ctx.rewards.grant(
				userId,
				rewards.map((r) => ({
					earned: {
						id: campaign.slug,
						kind: "battlepass" as const,
						name: campaign.name,
						numbers: [r.level],
					},
					itemRef: String(r.itemId),
					kind: "item" as const,
					qty: 1,
				})),
				{ reason: "battlepass.levelUp" }
			);
			items.push(...summary.items.map((i) => i.itemId));
		}
		const names = await StoreItemModel.find(
			{ _id: { $in: items } },
			{ name: 1, quality: 1 },
			{ session: ctx.session }
		).lean<{ _id: ObjectId; name: string; quality?: string }[]>();
		const byId = new Map(names.map((n) => [String(n._id), n]));
		ctx.notice(steamId, "battlepass.levelUp", {
			campaign: campaign.name,
			from,
			items: items.map((id) => ({
				id,
				name: byId.get(id)?.name ?? "",
				quality: byId.get(id)?.quality ?? "Common",
			})),
			level,
		});
		if (level >= campaign.maxLevel) {
			await shareBattlepassDone(
				userId,
				{ level, name: campaign.name, slug: campaign.slug },
				{
					now: ctx.occurredAt,
					refId: String(campaign._id),
					refType: "BattlepassCampaign",
					session: ctx.session,
				}
			);
		}
	}
	ctx.touch(steamId, "battlepass");
	return {
		applied: from < campaign.maxLevel,
		campaign: campaign.slug,
		from,
		items,
		level,
		xp,
	} satisfies BattlepassGrantResult;
};

/** `GET /battlepass/:campaign` (`current` = the active campaign): reward track. */
export async function battlepassTrack(
	slug: string,
	now = new Date()
): Promise<BattlepassTrack | null> {
	let target = slug.toLowerCase();
	if (target === "current") {
		const active = await activeCampaign(now);
		if (!active) {
			return null;
		}
		target = active.slug;
	}
	const detail = await getBattlepass(target, null);
	if (!detail) {
		return null;
	}
	return {
		campaign: {
			endsAt: unix(new Date(detail.campaign.endsAt)),
			name: detail.campaign.name,
			slug: detail.campaign.slug,
			startsAt: unix(new Date(detail.campaign.startsAt)),
		},
		levels: detail.levels.map((l) => ({
			items: l.items.map((i) => ({
				id: i.id,
				name: i.name,
				quality: i.quality,
			})),
			level: l.level,
		})),
		maxLevel:
			detail.maxLevel > 0 ? detail.maxLevel : BATTLEPASS.defaultMaxLevel,
		xpPerLevel: BATTLEPASS.xpPerLevel,
	};
}

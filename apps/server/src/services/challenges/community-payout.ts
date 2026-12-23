// Community contract rewards by place (#1406): paid once when a week whose
// goal was met is over, from the `community-challenge-payout` job. The tiers
// are in @hype/contracts/community-rewards.
//
// Order: the week is over and the grace has passed, so points that servers
// sent late are in and folded; the places are fixed in one transaction (one
// `community_rewards` row per player who is still owed something, unique per
// week and player); then each row is paid in a transaction of its own, claimed
// from "pending" to "paid" with its gems, chests and notification. A retry, a
// second job run or a restart finds no pending row and pays nothing more.
//
// Ties share a place (1, 1, 3). Accounts staff left out of the seasons hold no
// place; banned and deleted accounts keep theirs and get a "skipped" row. The
// Legendary chest that came when the goal was met is not paid again. Weeks
// from before this (no `rewardsByPlace`) are never touched.
import {
	type CommunityReward,
	type CommunityRewardSkip,
	communityRewardOwed,
	communityRewardText,
	communityRewardTier,
} from "@hype/contracts/community-rewards";
import {
	placeText,
	type SeasonChestTier,
} from "@hype/contracts/season-rewards";
import {
	CommunityChallengeContributionModel,
	CommunityChallengeWeekModel,
	CommunityRewardModel,
	type mongoose,
	StoreItemModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import { credit } from "@hype/db/lib/wallet";

import {
	pendingCommunityPoints,
	requestCommunityFold,
} from "../game/challenges-contracts/community-fold";
import { CHEST_ITEM_IDS } from "../game/economy/levelup";
import { type FoundRef, itemRefs, recordFound } from "../inventory/found";
import { grantItems } from "../inventory/items";
import { seasonExcludedIds } from "../progression/seasons/excluded";
import { type Place, skipsOf } from "../progression/seasons/rewards";

import { accountsOf, completeCommunityWeek } from "./community";

type Id = mongoose.Types.ObjectId;

/** How long after a week's end its places wait for points sent late. */
export const COMMUNITY_PAYOUT_GRACE_MS = 10 * 60_000;

/** The chest item of each tier (the level-up chests, by legacy id). */
export const CHEST_LEGACY_IDS: Record<SeasonChestTier, number> = {
	epic: CHEST_ITEM_IDS.Epic,
	legendary: CHEST_ITEM_IDS.Legendary,
	rare: CHEST_ITEM_IDS.Rare,
	uncommon: CHEST_ITEM_IDS.Uncommon,
};

type ChestItems = Map<SeasonChestTier, Id>;

interface PayoutWeek {
	_id: Id;
	goal: number;
	placesFixedAt?: Date | null;
	progress: number;
	status: string;
	week: number;
}

interface RewardRow {
	_id: Id;
	chests: { count: number; tier: SeasonChestTier }[];
	gems: number;
	rank: number;
	steamId: string;
	userId: Id;
}

export interface CommunityPayoutResult {
	/** Players paid by this run. */
	paid: number;
	/** What the week came to: paid by place, its goal missed, or still waiting. */
	state: "missed" | "paid" | "waiting";
	week: number;
}

/** Store item ids of the chests; throws when one is missing. */
async function chestItems(): Promise<ChestItems> {
	const items = await StoreItemModel.find(
		{ legacyId: { $in: Object.values(CHEST_LEGACY_IDS) } },
		{ _id: 1, legacyId: 1 }
	)
		.lean<{ _id: Id; legacyId: number }[]>()
		.exec();
	const out: ChestItems = new Map();
	for (const tier of ["epic", "legendary", "rare"] as const) {
		const item = items.find((i) => i.legacyId === CHEST_LEGACY_IDS[tier]);
		if (!item) {
			// The job fails and retries: no place is fixed or paid half.
			throw new Error(
				`Community reward chest ${CHEST_LEGACY_IDS[tier]} missing`
			);
		}
		out.set(tier, item._id);
	}
	return out;
}

/** Give rows with points their place: ties share one, the next is skipped. */
export function rankByPoints<T extends { points: number }>(
	rows: readonly T[]
): (T & { rank: number })[] {
	const sorted = [...rows].sort((a, b) => b.points - a.points);
	let rank = 0;
	return sorted.map((row, i) => {
		if (i === 0 || row.points !== sorted[i - 1]?.points) {
			rank = i + 1;
		}
		return { ...row, rank };
	});
}

/** Fix the places of a finished week, once: a row for each player owed more. */
async function fixPlaces(weekId: Id, now: Date): Promise<void> {
	const excluded = new Set(
		(await seasonExcludedIds({ fresh: true })).map(String)
	);
	await withTransaction(async (session) => {
		const claimed = await CommunityChallengeWeekModel.updateOne(
			{ _id: weekId, placesFixedAt: null, status: "completed" },
			{ $set: { placesFixedAt: now } },
			{ session }
		);
		if (claimed.modifiedCount === 0) {
			return;
		}
		const helpers = await CommunityChallengeContributionModel.find(
			{ points: { $gt: 0 }, weekId },
			{ points: 1, rewardedAt: 1, steamId: 1, userId: 1 }
		)
			.session(session)
			.lean();
		const accounts = await accountsOf(helpers, session);
		const ranked = rankByPoints(
			helpers.flatMap((h) => {
				const userId = accounts.get(h.steamId) ?? null;
				return userId && excluded.has(String(userId))
					? []
					: [
							{
								goalChestPaid: Boolean(h.rewardedAt),
								points: h.points,
								steamId: h.steamId,
								userId,
							},
						];
			})
		);
		const owed = ranked.flatMap((h) => {
			const tier = communityRewardTier(h.rank);
			const reward = tier ? communityRewardOwed(tier, h.goalChestPaid) : null;
			return reward && (reward.gems > 0 || reward.chests.length > 0)
				? [{ ...h, reward }]
				: [];
		});
		const skips = await skipsOf(
			owed.flatMap((h): Place[] =>
				h.userId ? [{ rank: h.rank, steamId: h.steamId, userId: h.userId }] : []
			),
			now
		);
		const rows = owed.map((h) => {
			const skip: CommunityRewardSkip | null = h.userId
				? (skips.get(String(h.userId)) ?? null)
				: "deleted";
			return {
				chests: [...h.reward.chests],
				gems: h.reward.gems,
				points: h.points,
				rank: h.rank,
				...(skip ? { skip } : {}),
				status: skip ? ("skipped" as const) : ("pending" as const),
				steamId: h.steamId,
				...(h.userId ? { userId: h.userId } : {}),
				weekId,
			};
		});
		if (rows.length > 0) {
			await CommunityRewardModel.insertMany(rows, { session });
		}
	});
}

/** "You finished #4 ... Your reward: ...", and what of it came before. */
function rewardMessage(week: number, rank: number, owed: CommunityReward) {
	const full = communityRewardTier(rank);
	const count = (r: CommunityReward | null) =>
		(r?.chests ?? []).reduce((sum, c) => sum + c.count, 0);
	const base = `You finished ${placeText(rank)} in the community goal of week ${week}. Your reward: ${communityRewardText(owed)}.`;
	return count(full) > count(owed)
		? `${base} The Legendary chest for the goal came earlier.`
		: base;
}

/** Pay one row. False when another run paid it first. */
async function payRow(
	row: RewardRow,
	week: PayoutWeek,
	items: ChestItems,
	now: Date
): Promise<boolean> {
	const { rank, steamId, userId } = row;
	const id = String(row._id);
	return await withTransaction(async (session) => {
		const claimed = await CommunityRewardModel.updateOne(
			{ _id: row._id, status: "pending" },
			{ $set: { paidAt: now, status: "paid" } },
			{ session }
		);
		if (claimed.modifiedCount === 0) {
			return false;
		}
		if (row.gems > 0) {
			await credit(userId, "gems", row.gems, {
				meta: { rank, week: week.week },
				reason: "community.reward",
				ref: { id: row._id, type: "CommunityReward" },
				session,
			});
		}
		const refs: FoundRef[] = [];
		for (const chest of row.chests) {
			const itemId = items.get(chest.tier);
			if (!itemId) {
				throw new Error(`No item for a ${chest.tier} chest`);
			}
			// biome-ignore lint/performance/noAwaitInLoops: one transaction, one write at a time
			const ids = await grantItems(
				{ steamId, userId },
				itemId,
				chest.count,
				session,
				{
					cause: {
						activity: "community-challenge",
						origin: "reward",
						ref: { id, type: "CommunityReward" },
					},
				}
			);
			refs.push(...itemRefs(ids, itemId));
		}
		// The found-items inbox and one notification; every row has a chest.
		await recordFound(
			{
				method: "reward",
				notice: () => ({
					href: "/contracts/community",
					message: rewardMessage(week.week, rank, row),
					payload: { rank, week: week.week, weekId: String(week._id) },
					title: `Community goal: week ${week.week}`,
					type: "challenges.community.reward",
				}),
				recipients: [{ refs, steamId, userId }],
			},
			session,
			now
		);
		await CommunityChallengeContributionModel.updateOne(
			{ rewardedAt: null, steamId, weekId: week._id },
			{ $set: { rewardedAt: now } },
			{ session }
		);
		return true;
	});
}

/** Pay every pending row of a week; one that fails does not stop the others. */
async function payRows(
	week: PayoutWeek,
	items: ChestItems,
	now: Date,
	signal?: AbortSignal
): Promise<{ errors: unknown[]; paid: number }> {
	const rows = await CommunityRewardModel.find({
		status: "pending",
		weekId: week._id,
	})
		.sort({ rank: 1 })
		.lean<RewardRow[]>()
		.exec();
	const errors: unknown[] = [];
	let paid = 0;
	for (const row of rows) {
		if (signal?.aborted) {
			break;
		}
		try {
			// biome-ignore lint/performance/noAwaitInLoops: one player, one transaction
			if (await payRow(row, week, items, now)) {
				paid += 1;
			}
		} catch (error) {
			errors.push(error);
		}
	}
	return { errors, paid };
}

const readWeek = (id: Id) =>
	CommunityChallengeWeekModel.findById(id).lean<PayoutWeek>().exec();

const settled = (id: Id, now: Date) =>
	CommunityChallengeWeekModel.updateOne(
		{ _id: id, settledAt: null },
		{ $set: { settledAt: now } }
	);

/** Take one finished week as far as it goes; done once it is settled. */
async function settleWeek(
	id: Id,
	now: Date,
	signal?: AbortSignal
): Promise<CommunityPayoutResult | null> {
	// Points sent late count before the places are fixed.
	await requestCommunityFold(String(id));
	let week = await readWeek(id);
	if (!week) {
		return null;
	}
	const number = week.week;
	if (!week.placesFixedAt && (await pendingCommunityPoints(id)) > 0) {
		return { paid: 0, state: "waiting", week: number };
	}
	if (week.status === "active") {
		if (week.progress < week.goal) {
			await settled(id, now);
			return { paid: 0, state: "missed", week: number };
		}
		// The goal was met by points that came in after the week's end.
		await completeCommunityWeek(id, now);
		week = (await readWeek(id)) ?? week;
	}
	const items = await chestItems();
	if (!week.placesFixedAt) {
		await fixPlaces(id, now);
	}
	const { errors, paid } = await payRows(week, items, now, signal);
	if (errors.length > 0) {
		throw new AggregateError(
			errors,
			`Community week ${number}: ${errors.length} rewards not paid`
		);
	}
	const left = await CommunityRewardModel.exists({
		status: "pending",
		weekId: id,
	});
	if (left) {
		return { paid, state: "waiting", week: number };
	}
	await settled(id, now);
	return { paid, state: "paid", week: number };
}

/**
 * Pay every finished week that is rewarded by place and not settled yet. Safe
 * to run twice, also at the same time. Throws after the last week when a
 * reward could not be paid, so the job alerts and the next run tries again.
 */
export async function settleCommunityWeeks({
	now = new Date(),
	signal,
}: {
	now?: Date;
	signal?: AbortSignal;
} = {}): Promise<CommunityPayoutResult[]> {
	const weeks = await CommunityChallengeWeekModel.find(
		{
			expiresAt: { $lte: new Date(now.getTime() - COMMUNITY_PAYOUT_GRACE_MS) },
			rewardsByPlace: true,
			settledAt: null,
		},
		{ _id: 1 }
	)
		.sort({ week: 1 })
		.lean<{ _id: Id }[]>()
		.exec();
	const results: CommunityPayoutResult[] = [];
	const errors: unknown[] = [];
	for (const week of weeks) {
		if (signal?.aborted) {
			break;
		}
		try {
			// biome-ignore lint/performance/noAwaitInLoops: one week at a time
			const result = await settleWeek(week._id, now, signal);
			if (result) {
				results.push(result);
			}
		} catch (error) {
			errors.push(error);
		}
	}
	if (errors.length > 0) {
		const reasons = errors.map((e) => (e instanceof Error ? e.message : e));
		throw new AggregateError(
			errors,
			`Community week payout failed: ${reasons.join("; ")}`
		);
	}
	return results;
}

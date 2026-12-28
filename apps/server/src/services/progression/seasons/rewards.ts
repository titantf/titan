// Season top 100 rewards (#753): paid once by final place when a season is
// frozen, from the `season-rollover` job (./freeze.ts). The tiers are in
// @hype/contracts/season-rewards.
//
// Exactly once: every rewarded place is one `season_rewards` row, unique per
// (season, user). A paid row is created in the same transaction as the gems or
// credits, the career XP, the chests and the notification, so a retry, a second job run or a
// restart hits the unique index and pays nothing more. Ties share a place
// (competition ranking), so every tied player gets that place's tier and the
// next place is skipped (1, 2, 2, 4). Banned and deleted accounts get a
// "skipped" row and nothing else. Accounts staff left out of the seasons
// (./excluded.ts) have no standing, so the places run over the other players;
// one flagged after the freeze gets an "excluded" skipped row. Once every place
// has a row, the season gets `rewardsPaidAt` and one feed post names the top 3.
// A place that fails is passed over (#4065): the others are paid, the season
// stays open and the next run tries that place again.
import {
	placeText,
	SEASON_REWARD_TOP,
	type SeasonChestTier,
	type SeasonPayoutSkip,
	seasonRewardText,
	seasonRewardTier,
} from "@hype/contracts/season-rewards";
import {
	type mongoose,
	PostModel,
	ProfileModel,
	SeasonModel,
	SeasonRewardModel,
	SeasonStandingModel,
	StoreItemModel,
	UserModel,
} from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { withTransaction } from "@hype/db/lib/tx";
import { credit } from "@hype/db/lib/wallet";

import { Failures } from "../../../lib/failures";
import { MILLI_XP, raiseCareerXp } from "../../core/career-xp";
import { notify } from "../../core/notifications";
import { recordXpDay } from "../../core/xp-day";
import { CHEST_ITEM_IDS } from "../../game/economy/levelup";
import { grantItems } from "../../inventory/items";
import { shareSeasonPlace } from "../../social/moment-events-site";
import { publishSystemPost } from "../../social/system-posts";
import { clearCache } from "../../stats/cache";

type ObjectId = mongoose.Types.ObjectId;

export interface Place {
	rank: number;
	steamId: string;
	userId: ObjectId;
}

/** The chest item of each tier (the level-up chests, by legacy id). */
const CHEST_LEGACY_IDS: Record<SeasonChestTier, number> = {
	epic: CHEST_ITEM_IDS.Epic,
	legendary: CHEST_ITEM_IDS.Legendary,
	rare: CHEST_ITEM_IDS.Rare,
	uncommon: CHEST_ITEM_IDS.Uncommon,
};

/** The feed post names this many winners. */
const ANNOUNCED = 3;

export interface SeasonPayoutResult {
	paid: number;
	season: number;
	skipped: number;
}

export const seasonHref = (season: number) =>
	`/leaderboards/seasons?season=${season}`;

/**
 * Why a place is not paid: a ban that still runs, a deleted account, or an
 * account left out of the seasons after its standing was frozen.
 */
export async function skipsOf(
	places: Pick<Place, "steamId" | "userId">[],
	now: Date
): Promise<Map<string, SeasonPayoutSkip>> {
	const [users, profiles] = await Promise.all([
		UserModel.find(
			{ _id: { $in: places.map((p) => p.userId) } },
			{ banExpires: 1, banned: 1, seasonExcluded: 1 }
		)
			.lean<
				{
					_id: ObjectId;
					banExpires?: Date | null;
					banned?: boolean | null;
					seasonExcluded?: boolean | null;
				}[]
			>()
			.exec(),
		ProfileModel.find(
			{ steamId: { $in: places.map((p) => p.steamId) } },
			{ steamId: 1 }
		)
			.lean<{ steamId: string }[]>()
			.exec(),
	]);
	const userById = new Map(users.map((u) => [String(u._id), u]));
	const hasProfile = new Set(profiles.map((p) => p.steamId));
	const out = new Map<string, SeasonPayoutSkip>();
	for (const p of places) {
		const user = userById.get(String(p.userId));
		if (!(user && hasProfile.has(p.steamId))) {
			out.set(String(p.userId), "deleted");
		} else if (user.banned && !(user.banExpires && user.banExpires <= now)) {
			out.set(String(p.userId), "banned");
		} else if (user.seasonExcluded) {
			out.set(String(p.userId), "excluded");
		}
	}
	return out;
}

/** Store item ids of the chests the paid places need; throws when one is missing. */
export async function chestItems(
	places: Place[]
): Promise<Map<SeasonChestTier, ObjectId>> {
	const tiers = new Set<SeasonChestTier>();
	for (const p of places) {
		const tier = seasonRewardTier(p.rank);
		if (tier && tier.chests.count > 0) {
			tiers.add(tier.chests.tier);
		}
	}
	const wanted = [...tiers].map((t) => CHEST_LEGACY_IDS[t]);
	const items = await StoreItemModel.find(
		{ legacyId: { $in: wanted } },
		{ _id: 1, legacyId: 1 }
	)
		.lean<{ _id: ObjectId; legacyId: number }[]>()
		.exec();
	const out = new Map<SeasonChestTier, ObjectId>();
	for (const tier of tiers) {
		const item = items.find((i) => i.legacyId === CHEST_LEGACY_IDS[tier]);
		if (!item) {
			// The job fails and retries: nobody is paid half a reward.
			throw new Error(`Season reward chest ${CHEST_LEGACY_IDS[tier]} missing`);
		}
		out.set(tier, item._id);
	}
	return out;
}

/** Pay one place. False when it already has its row (paid before). */
async function payPlace(
	season: { name: string; number: number },
	place: Place,
	chests: Map<SeasonChestTier, ObjectId>
): Promise<boolean> {
	const tier = seasonRewardTier(place.rank);
	if (!tier) {
		return false;
	}
	const { rank, steamId, userId } = place;
	try {
		return await withTransaction(async (session) => {
			const [row] = await SeasonRewardModel.create(
				[
					{
						chests: tier.chests,
						creditsCents: tier.creditsCents,
						gems: tier.gems,
						rank,
						season: season.number,
						status: "paid",
						steamId,
						userId,
						xp: tier.xp,
					},
				],
				{ session }
			);
			const ref = { id: row?._id, type: "SeasonReward" };
			const meta = { rank, season: season.number };
			const wallet = { meta, reason: "season.reward", ref, session };
			if (tier.gems > 0) {
				await credit(userId, "gems", tier.gems, wallet);
			}
			if (tier.creditsCents > 0) {
				await credit(userId, "credits", tier.creditsCents, wallet);
			}
			if (tier.xp > 0) {
				// Career XP only: no addSeasonXp, so it is no head start in the
				// next season.
				const career = await raiseCareerXp({
					line: {
						meta,
						reason: "season.reward",
						ref: { id: String(row?._id), type: "SeasonReward" },
					},
					milliXp: tier.xp * MILLI_XP,
					session,
					userId,
				});
				await recordXpDay(steamId, career?.xp ?? 0, "other", session);
			}
			const chestId = chests.get(tier.chests.tier);
			if (chestId && tier.chests.count > 0) {
				await grantItems(
					{ steamId, userId },
					chestId,
					tier.chests.count,
					session,
					{
						cause: {
							activity: "season",
							earned: {
								kind: "season",
								name: season.name,
								numbers: [rank],
							},
							origin: "reward",
							ref: { id: String(row?._id), type: "SeasonReward" },
						},
					}
				);
			}
			await notify(
				{
					category: "activity",
					href: seasonHref(season.number),
					message: `You finished ${season.name} in place ${placeText(rank)}. Your reward: ${seasonRewardText(tier)}.`,
					payload: { rank, season: season.number },
					recipientId: userId,
					title: `${season.name} reward`,
					type: "season.reward",
				},
				session
			);
			await shareSeasonPlace(
				userId,
				{ name: season.name, rank, season: season.number },
				{ session }
			);
			return true;
		});
	} catch (error) {
		if (isDuplicateKeyError(error)) {
			return false;
		}
		throw error;
	}
}

/** A row that says why a place was not paid (never overwrites a row). */
async function skipPlace(
	season: number,
	place: Place,
	skip: SeasonPayoutSkip
): Promise<void> {
	try {
		await SeasonRewardModel.updateOne(
			{ season, userId: place.userId },
			{
				$setOnInsert: {
					rank: place.rank,
					season,
					skip,
					status: "skipped",
					steamId: place.steamId,
					userId: place.userId,
				},
			},
			{ upsert: true }
		);
	} catch (error) {
		if (!isDuplicateKeyError(error)) {
			throw error;
		}
	}
}

/** Mark the season paid and post its top 3 to the feed, once. */
async function finish(
	season: { name: string; number: number },
	now: Date
): Promise<void> {
	const top = await SeasonRewardModel.find(
		{ rank: { $lte: ANNOUNCED }, season: season.number, status: "paid" },
		{ rank: 1, steamId: 1 }
	)
		.sort({ rank: 1, _id: 1 })
		.limit(ANNOUNCED)
		.lean<{ rank: number; steamId: string }[]>()
		.exec();
	const names = await ProfileModel.find(
		{ steamId: { $in: top.map((t) => t.steamId) } },
		{ name: 1, steamId: 1 }
	)
		.lean<{ name?: string; steamId: string }[]>()
		.exec();
	const nameOf = new Map(names.map((p) => [p.steamId, p.name || p.steamId]));
	await withTransaction(async (session) => {
		const flipped = await SeasonModel.updateOne(
			{ number: season.number, rewardsPaidAt: null, status: "frozen" },
			{ $set: { rewardsPaidAt: now } },
			{ session }
		);
		if (flipped.modifiedCount === 0 || top.length === 0) {
			return;
		}
		const posted = await PostModel.exists({
			kind: "season_top",
			refId: String(season.number),
		}).session(session);
		if (posted) {
			return;
		}
		await publishSystemPost(
			"season_top",
			{
				name: season.name,
				season: season.number,
				top: top.map((t) => ({
					name: nameOf.get(t.steamId) ?? t.steamId,
					rank: t.rank,
					steamId: t.steamId,
				})),
			},
			{ refId: String(season.number), refType: "Season", session }
		);
	});
}

/**
 * Pay the top 100 of a frozen season that is not paid yet. A season that is
 * still running (or unknown, or paid) pays nothing and returns null.
 */
export async function paySeasonRewards(
	number: number,
	opts: { now?: Date; signal?: AbortSignal } = {}
): Promise<SeasonPayoutResult | null> {
	const now = opts.now ?? new Date();
	const season = await SeasonModel.findOne(
		{ number },
		{ name: 1, number: 1, rewardsPaidAt: 1, status: 1 }
	)
		.lean<{
			name: string;
			number: number;
			rewardsPaidAt?: Date | null;
			status: string;
		}>()
		.exec();
	if (season?.status !== "frozen" || season.rewardsPaidAt) {
		return null;
	}
	const [places, done] = await Promise.all([
		SeasonStandingModel.find(
			{ rank: { $lte: SEASON_REWARD_TOP }, season: number, xp: { $gt: 0 } },
			{ _id: 0, rank: 1, steamId: 1, userId: 1 }
		)
			.sort({ rank: 1, _id: 1 })
			.lean<Place[]>()
			.exec(),
		SeasonRewardModel.distinct("userId", { season: number }),
	]);
	const doneIds = new Set(done.map(String));
	const open = places.filter((p) => !doneIds.has(String(p.userId)));
	const skips = await skipsOf(open, now);
	const chests = await chestItems(
		open.filter((p) => !skips.has(String(p.userId)))
	);
	const result: SeasonPayoutResult = { paid: 0, season: number, skipped: 0 };
	const failures = new Failures();
	for (const place of open) {
		opts.signal?.throwIfAborted();
		const { rank } = place;
		const userId = String(place.userId);
		// biome-ignore lint/performance/noAwaitInLoops: one place at a time
		await failures.run(
			{ action: "seasons.reward_failed", rank, season: number, userId },
			async () => {
				const skip = skips.get(userId);
				if (skip) {
					await skipPlace(number, place, skip);
					result.skipped += 1;
				} else if (await payPlace(season, place, chests)) {
					result.paid += 1;
				}
			}
		);
	}
	failures.throwIfAny(`players did not get their reward for season ${number}`);
	await finish(season, now);
	clearCache("seasons:");
	return result;
}

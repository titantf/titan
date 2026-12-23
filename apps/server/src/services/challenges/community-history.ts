// The last weeks of the community challenge for the Community tab (#1504):
// whether the goal was met, how many players helped, the best of them and what
// was really paid, plus the chests as store items. Every lookup is one query
// for all weeks together, and the answer is shared for a minute: it is the
// same for everyone, and the home page reads it too.
import type {
	CommunityOverview,
	CommunityWeekPaid,
	RecentCommunityWeek,
} from "@hype/contracts/challenges";
import type { CommunityReward } from "@hype/contracts/community-rewards";
import { SEASON_CHEST_TIERS } from "@hype/contracts/season-rewards";
import {
	CommunityChallengeContributionModel,
	CommunityChallengeModel,
	CommunityChallengeWeekModel,
	CommunityRewardModel,
	type mongoose,
	StoreItemModel,
} from "@hype/db";

import { sortBy } from "../commerce/sort";
import { toItemDefView } from "../inventory/catalog";
import {
	seasonExcludedIds,
	withoutExcluded,
} from "../progression/seasons/excluded";
import { cached } from "../stats/cache";

import { CHEST_LEGACY_IDS } from "./community-payout";
import { percent } from "./rules";
import { userViews } from "./views";

type Id = mongoose.Types.ObjectId;
type Chests = NonNullable<CommunityOverview["chests"]>;

/** Eight past weeks and the one that runs. */
const RECENT_WEEKS = 9;
const TOP_PLAYERS = 5;
const TTL_MS = 60_000;

interface HelpersRow {
	_id: Id;
	participants: number;
	/** The last time a helper of the week got the goal's chest. */
	rewardedAt: Date | null;
}

interface TopRow {
	_id: Id;
	top: { points: number; userId?: Id | null }[];
}

interface PaidRow {
	_id: Id;
	chests: { count: number; tier: string }[][];
	gems: number;
}

const byWeek = <T extends { _id: Id }>(rows: T[]): Map<string, T> =>
	new Map(rows.map((row) => [String(row._id), row]));

/** How many helped each week, and whether they got their chest. */
const readHelpers = (weekIds: Id[]) =>
	CommunityChallengeContributionModel.aggregate<HelpersRow>([
		{ $match: { weekId: { $in: weekIds } } },
		{
			$group: {
				_id: "$weekId",
				participants: { $sum: 1 },
				rewardedAt: { $max: "$rewardedAt" },
			},
		},
	]);

/** The best few of each week; accounts left out by staff hold no place. */
async function readTop(weekIds: Id[]): Promise<TopRow[]> {
	const ranked = withoutExcluded(await seasonExcludedIds());
	return await CommunityChallengeContributionModel.aggregate<TopRow>([
		{ $match: { ...ranked, points: { $gt: 0 }, weekId: { $in: weekIds } } },
		{
			$group: {
				_id: "$weekId",
				top: {
					$topN: {
						n: TOP_PLAYERS,
						output: { points: "$points", userId: "$userId" },
						sortBy: sortBy(["points", -1], ["_id", 1]),
					},
				},
			},
		},
	]);
}

/** What was paid by place in each week: paid rows only. */
const readPaid = (weekIds: Id[]) =>
	CommunityRewardModel.aggregate<PaidRow>([
		{ $match: { status: "paid", weekId: { $in: weekIds } } },
		{
			$group: {
				_id: "$weekId",
				chests: { $push: "$chests" },
				gems: { $sum: "$gems" },
			},
		},
	]);

/** The paid rows of a week added up, best chest first. */
function paidByPlace(row: PaidRow | undefined): CommunityReward | null {
	if (!row) {
		return null;
	}
	const counts = new Map<string, number>();
	for (const chest of row.chests.flat()) {
		counts.set(chest.tier, (counts.get(chest.tier) ?? 0) + chest.count);
	}
	const chests = SEASON_CHEST_TIERS.flatMap((tier) => {
		const count = counts.get(tier) ?? 0;
		return count > 0 ? [{ count, tier }] : [];
	});
	return chests.length > 0 || row.gems > 0 ? { chests, gems: row.gems } : null;
}

function paidOf(
	status: string,
	helpers: HelpersRow | undefined,
	row: PaidRow | undefined
): CommunityWeekPaid | null {
	const everyone = status === "completed" && Boolean(helpers?.rewardedAt);
	const places = paidByPlace(row);
	return everyone || places ? { everyone, places } : null;
}

async function readRecent(): Promise<RecentCommunityWeek[]> {
	const weeks = await CommunityChallengeWeekModel.find({})
		.sort({ week: -1 })
		.limit(RECENT_WEEKS)
		.lean();
	const weekIds = weeks.map((w) => w._id);
	const [challenges, helperRows, topRows, paidRows] = await Promise.all([
		CommunityChallengeModel.find(
			{ _id: { $in: weeks.map((w) => w.challengeId) } },
			{ name: 1 }
		).lean(),
		readHelpers(weekIds),
		readTop(weekIds),
		readPaid(weekIds),
	]);
	const users = await userViews(
		topRows.flatMap((row) => row.top.map((t) => t.userId))
	);
	const names = new Map(challenges.map((c) => [String(c._id), c.name]));
	const helpers = byWeek(helperRows);
	const top = byWeek(topRows);
	const paid = byWeek(paidRows);
	return weeks.map((w) => {
		const id = String(w._id);
		return {
			challengeName: names.get(String(w.challengeId)) ?? "Community goal",
			completedAt: w.completedAt ? w.completedAt.toISOString() : null,
			goal: w.goal,
			id,
			paid: paidOf(w.status, helpers.get(id), paid.get(id)),
			participants: helpers.get(id)?.participants ?? 0,
			percent: percent(w.progress, w.goal),
			progress: w.progress,
			status: w.status,
			topContributors: (top.get(id)?.top ?? []).flatMap((t) => {
				const user = users.get(String(t.userId));
				return user ? [{ points: t.points, user }] : [];
			}),
			week: w.week,
		};
	});
}

/** The most recent weeks, newest first, with the one that runs. */
export const recentCommunityWeeks = (): Promise<RecentCommunityWeek[]> =>
	cached("community:recent", TTL_MS, readRecent);

async function readChests(): Promise<Chests> {
	const docs = await StoreItemModel.find({
		legacyId: { $in: Object.values(CHEST_LEGACY_IDS) },
	}).lean();
	const out: Chests = {};
	for (const tier of SEASON_CHEST_TIERS) {
		const doc = docs.find((d) => d.legacyId === CHEST_LEGACY_IDS[tier]);
		if (doc) {
			const view = toItemDefView(doc);
			out[tier] = {
				description: view.description,
				image: view.image,
				itemId: view.itemId,
				name: view.name,
				quality: view.quality,
				type: view.type,
			};
		}
	}
	return out;
}

/** The chests of the rewards as store items, for their pictures. */
export const communityChests = () =>
	cached("community:chests", TTL_MS, readChests);

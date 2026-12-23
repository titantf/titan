// Weekly community challenges (communitychallenge_refresh.php,
// communitychallenge_complete.php) + read models for the hub and the feed.
import type { CommunityPart, CommunityWeek } from "@hype/contracts/challenges";
import {
	COMMUNITY_GOAL_REWARD,
	COMMUNITY_TOP_TEXT,
} from "@hype/contracts/community-rewards";
import {
	ActivityModel,
	COMMUNITY_CHALLENGE_REWARD_ITEM_LEGACY_ID,
	CommunityChallengeContributionModel,
	CommunityChallengeModel,
	CommunityChallengeWeekModel,
	type mongoose,
	ProfileModel,
	StoreItemModel,
} from "@hype/db";
import { randomInt } from "@hype/db/lib/fair";
import { withTransaction } from "@hype/db/lib/tx";

import { recordFound } from "../inventory/found";
import { grantItemToMany } from "../inventory/items";
import {
	seasonExcludedIds,
	withoutExcluded,
} from "../progression/seasons/excluded";
import { skipsOf } from "../progression/seasons/rewards";

import { announce } from "./discord";
import { nextWednesday, percent } from "./rules";
import { userViews } from "./views";

type Id = mongoose.Types.ObjectId;

export type CommunityWeekView = CommunityWeek;

const TOP_CONTRIBUTORS = 10;
const REWARD_MESSAGE =
	"You have received a legendary chest for participating and helping to complete this week's community goal. Next week's reward may be different.";
/** The same in a week that also pays by place when it ends (#1406). */
const BY_PLACE_MESSAGE = `You helped to complete this week's community goal: here is your ${COMMUNITY_GOAL_REWARD}. ${COMMUNITY_TOP_TEXT}`;

/* ------------------------------- read side -------------------------------- */

type WeekDoc = NonNullable<
	Awaited<ReturnType<typeof CommunityChallengeWeekModel.findOne>>
>;

async function toView(
	week: Pick<
		WeekDoc,
		| "_id"
		| "challengeId"
		| "completedAt"
		| "expiresAt"
		| "goal"
		| "progress"
		| "rewardsByPlace"
		| "startedAt"
		| "status"
		| "week"
	>
): Promise<CommunityWeekView> {
	// Accounts staff left out of the seasons hold no place here either.
	const ranked = withoutExcluded(await seasonExcludedIds());
	const [challenge, participants, top] = await Promise.all([
		CommunityChallengeModel.findById(week.challengeId, { name: 1 }).lean(),
		CommunityChallengeContributionModel.countDocuments({ weekId: week._id }),
		CommunityChallengeContributionModel.find(
			{ ...ranked, weekId: week._id },
			{ points: 1, userId: 1 }
		)
			.sort({ points: -1, _id: 1 })
			.limit(TOP_CONTRIBUTORS)
			.lean(),
	]);
	const users = await userViews(top.map((t) => t.userId));
	return {
		challengeName: challenge?.name ?? "Community goal",
		completedAt: week.completedAt ? week.completedAt.toISOString() : null,
		expiresAt: week.expiresAt.toISOString(),
		goal: week.goal,
		id: String(week._id),
		participants,
		percent: percent(week.progress, week.goal),
		progress: week.progress,
		rewardsByPlace: week.rewardsByPlace === true,
		startedAt: week.startedAt.toISOString(),
		status: week.status as "active" | "completed",
		topContributors: top.map((t) => ({
			points: t.points,
			user: t.userId ? (users.get(String(t.userId)) ?? null) : null,
		})),
		week: week.week,
	};
}

/** Latest week that has not expired yet (legacy: challenge_expire >= now ORDER BY id DESC). */
export async function currentCommunityWeek(now = new Date()) {
	const week = await CommunityChallengeWeekModel.findOne({
		expiresAt: { $gte: now },
	})
		.sort({ week: -1 })
		.lean();
	return week ? toView(week) : null;
}

/**
 * The viewer's own part of a week: their points and place (null at 0 points,
 * and for an account staff left out of the seasons: it holds no place).
 * Every player with points gets the Legendary chest when the goal is met.
 */
export async function communityPartOf(
	weekId: string,
	steamId: string
): Promise<CommunityPart> {
	const row = await CommunityChallengeContributionModel.findOne(
		{ steamId, weekId },
		{ points: 1, userId: 1 }
	).lean();
	const points = Math.max(0, Math.floor(row?.points ?? 0));
	if (points <= 0) {
		return { points: 0, rank: null };
	}
	const excluded = await seasonExcludedIds();
	if (excluded.some((id) => String(id) === String(row?.userId))) {
		return { points, rank: null };
	}
	const ahead = await CommunityChallengeContributionModel.countDocuments({
		...withoutExcluded(excluded),
		points: { $gt: row?.points ?? 0 },
		weekId,
	});
	return { points, rank: ahead + 1 };
}

export async function communityWeekByNumber(weekNumber: number) {
	const week = await CommunityChallengeWeekModel.findOne({
		week: weekNumber,
	}).lean();
	return week ? toView(week) : null;
}

/* ------------------------------- jobs ------------------------------------- */

export type RefreshResult =
	| { created: false; reason: "active-week" | "empty-pool" | "race" }
	| { created: true; week: number; weekId: string };

/**
 * Start the next weekly community challenge when no week is running.
 * Picks a random enabled challenge different from the previous one; the week
 * runs until next Wednesday 00:00 +0800 (Asia/Singapore). Idempotent: `week` is unique, and a
 * running week short-circuits.
 */
export async function refreshCommunityChallenge(
	now = new Date()
): Promise<RefreshResult> {
	const running = await CommunityChallengeWeekModel.exists({
		expiresAt: { $gt: now },
	});
	if (running) {
		return { created: false, reason: "active-week" };
	}
	const latest = await CommunityChallengeWeekModel.findOne({})
		.sort({ week: -1 })
		.lean();
	let pool = await CommunityChallengeModel.find(
		{
			disabled: false,
			...(latest ? { _id: { $ne: latest.challengeId } } : {}),
		},
		{ name: 1, points: 1 }
	).lean();
	if (pool.length === 0) {
		// Only one enabled challenge: legacy would have failed; repeat it instead.
		pool = await CommunityChallengeModel.find(
			{ disabled: false },
			{ name: 1, points: 1 }
		).lean();
	}
	if (pool.length === 0) {
		return { created: false, reason: "empty-pool" };
	}
	const picked = pool[randomInt(0, pool.length)];
	if (!picked) {
		return { created: false, reason: "empty-pool" };
	}
	const weekNumber = (latest?.week ?? 0) + 1;
	let weekId: Id;
	try {
		weekId = await withTransaction(async (session) => {
			const [doc] = await CommunityChallengeWeekModel.create(
				[
					{
						challengeId: picked._id,
						expiresAt: nextWednesday(now),
						goal: picked.points,
						progress: 0,
						rewardsByPlace: true,
						startedAt: now,
						status: "active",
						week: weekNumber,
					},
				],
				{ session }
			);
			if (!doc) {
				throw new Error("insert failed");
			}
			// Legacy activity post type 16 (new community challenge).
			await ActivityModel.create(
				[
					{
						createdAt: now,
						payload: {
							byPlace: true,
							goal: picked.points,
							name: picked.name,
							week: weekNumber,
						},
						refId: String(doc._id),
						refType: "CommunityChallengeWeek",
						type: "challenges.community.started",
					},
				],
				{ session }
			);
			return doc._id;
		});
	} catch (error) {
		if ((error as { code?: number }).code === 11_000) {
			return { created: false, reason: "race" };
		}
		throw error;
	}
	await announce({
		description: `**${picked.name} (${picked.points.toLocaleString("en-US")})**\nA new community goal has started. Everyone who helps gets a ${COMMUNITY_GOAL_REWARD} when the goal is met. ${COMMUNITY_TOP_TEXT}`,
		thumbnail: "https://media2.giphy.com/media/26DNj3iQi58mrvTDW/giphy.gif",
		title: `Community goal: week ${weekNumber}`,
	});
	return { created: true, week: weekNumber, weekId: String(weekId) };
}

export type CompleteResult =
	| { completed: false; reason: "no-week" | "not-reached" | "already" }
	| { completed: true; rewarded: number; week: number };

/**
 * The accounts of these helpers by steamid; one recorded by steamid only is
 * looked up in the profiles. Without an account they are left out.
 */
export async function accountsOf(
	helpers: readonly { steamId: string; userId?: unknown }[],
	session: mongoose.ClientSession
): Promise<Map<string, Id>> {
	const missing = helpers.filter((c) => !c.userId).map((c) => c.steamId);
	const profiles = missing.length
		? await ProfileModel.find(
				{ steamId: { $in: missing } },
				{ steamId: 1, userId: 1 }
			)
				.session(session)
				.lean()
		: [];
	const bySteam = new Map(profiles.map((p) => [p.steamId, p.userId]));
	const out = new Map<string, Id>();
	for (const c of helpers) {
		const userId = (c.userId ?? bySteam.get(c.steamId)) as Id | undefined;
		if (userId) {
			out.set(c.steamId, userId);
		}
	}
	return out;
}

/**
 * Who gets the chest of the goal now, of the helpers without it. A week that
 * pays by place follows the season payout: no points, a ban or a deleted or
 * left out account gets nothing.
 */
async function chestRecipients(
	week: Pick<WeekDoc, "_id" | "rewardsByPlace">,
	session: mongoose.ClientSession,
	now: Date
): Promise<{ steamId: string; userId: Id }[]> {
	const byPlace = week.rewardsByPlace === true;
	const helpers = await CommunityChallengeContributionModel.find(
		{
			rewardedAt: null,
			weekId: week._id,
			...(byPlace ? { points: { $gt: 0 } } : {}),
		},
		{ steamId: 1, userId: 1 }
	)
		.session(session)
		.lean();
	const accounts = await accountsOf(helpers, session);
	const recipients = new Map<string, { steamId: string; userId: Id }>();
	for (const [steamId, userId] of accounts) {
		recipients.set(String(userId), { steamId, userId });
	}
	const list = [...recipients.values()];
	if (!byPlace) {
		return list;
	}
	const skips = await skipsOf(
		list.map((r) => ({ ...r, rank: 0 })),
		now
	);
	return list.filter((r) => !skips.has(String(r.userId)));
}

/**
 * Complete the current week when its progress reached the goal: every
 * participant gets one Legendary chest (store item 2518) and a notification,
 * the week is marked completed and announced. One transaction; the week is
 * claimed with a conditional update so running twice rewards nobody twice.
 * What the better places get on top is paid when the week ends
 * (./community-payout.ts).
 */
export async function completeCommunityChallenge(
	now = new Date()
): Promise<CompleteResult> {
	return await completeWeek(
		await CommunityChallengeWeekModel.findOne({
			expiresAt: { $gte: now },
		})
			.sort({ week: -1 })
			.lean(),
		now
	);
}

/** The same for one week, also after its end: late points can meet the goal. */
export async function completeCommunityWeek(
	weekId: Id,
	now = new Date()
): Promise<CompleteResult> {
	return await completeWeek(
		await CommunityChallengeWeekModel.findById(weekId).lean(),
		now
	);
}

async function completeWeek(
	current: Pick<
		WeekDoc,
		| "_id"
		| "challengeId"
		| "goal"
		| "progress"
		| "rewardsByPlace"
		| "status"
		| "week"
	> | null,
	now: Date
): Promise<CompleteResult> {
	if (!current) {
		return { completed: false, reason: "no-week" };
	}
	const byPlace = current.rewardsByPlace === true;
	if (current.status !== "active") {
		return { completed: false, reason: "already" };
	}
	if (current.progress < current.goal) {
		return { completed: false, reason: "not-reached" };
	}
	const rewardItem = await StoreItemModel.findOne(
		{ legacyId: COMMUNITY_CHALLENGE_REWARD_ITEM_LEGACY_ID },
		{ _id: 1 }
	).lean();
	if (!rewardItem) {
		throw new Error(
			`Community challenge reward item ${COMMUNITY_CHALLENGE_REWARD_ITEM_LEGACY_ID} (Legendary chest) is missing from store_items`
		);
	}
	const challenge = await CommunityChallengeModel.findById(
		current.challengeId,
		{ name: 1, points: 1 }
	).lean();
	const title = `Community goal: week ${current.week}`;

	const result = await withTransaction(async (session) => {
		const claimed = await CommunityChallengeWeekModel.findOneAndUpdate(
			{
				_id: current._id,
				$expr: { $gte: ["$progress", "$goal"] },
				status: "active",
			},
			{ $set: { completedAt: now, status: "completed" } },
			{ returnDocument: "after", session }
		).lean();
		if (!claimed) {
			return null;
		}
		const list = await chestRecipients(current, session, now);
		if (list.length > 0) {
			// Through the item gateway: serials, history and the drops feed, and
			// each copy's level rolled by the server like grantItems.
			const rowIds = await grantItemToMany(list, rewardItem._id, session, {
				activity: "community-challenge",
				origin: "reward",
				ref: { id: current._id, type: "CommunityChallengeWeek" },
			});
			// The found-items inbox: one entry and one notification each.
			await recordFound(
				{
					method: "reward",
					notice: () => ({
						message: byPlace ? BY_PLACE_MESSAGE : REWARD_MESSAGE,
						payload: { week: current.week, weekId: String(current._id) },
						title,
						type: "challenges.community.reward",
					}),
					recipients: list.map((r, i) => ({
						refs: [
							{
								id: String(rowIds[i]),
								itemId: rewardItem._id,
								kind: "item" as const,
							},
						],
						steamId: r.steamId,
						userId: r.userId,
					})),
				},
				session,
				now
			);
		}
		await CommunityChallengeContributionModel.updateMany(
			{
				rewardedAt: null,
				weekId: current._id,
				// By place: who got no chest now is looked at again at the end.
				...(byPlace ? { steamId: { $in: list.map((r) => r.steamId) } } : {}),
			},
			{ $set: { rewardedAt: now } },
			{ session }
		);
		// Legacy activity post type 17 (community challenge completed).
		await ActivityModel.create(
			[
				{
					createdAt: now,
					payload: {
						...(byPlace ? { byPlace: true } : {}),
						goal: current.goal,
						name: challenge?.name ?? "",
						rewarded: list.length,
						week: current.week,
					},
					refId: String(current._id),
					refType: "CommunityChallengeWeek",
					type: "challenges.community.completed",
				},
			],
			{ session }
		);
		return list.length;
	});
	if (result === null) {
		return { completed: false, reason: "already" };
	}
	await announce({
		description: `**${challenge?.name ?? "Community goal"} (${(challenge?.points ?? current.goal).toLocaleString("en-US")})**\nThe community goal for this week has been completed. Everyone who contributed to the goal has been rewarded.${byPlace ? ` ${COMMUNITY_TOP_TEXT}` : ""}`,
		thumbnail: "https://emoji.gg/assets/emoji/8777_Approval.gif",
		title: `Community goal complete: week ${current.week}`,
	});
	return { completed: true, rewarded: result, week: current.week };
}

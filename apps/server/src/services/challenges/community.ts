// Weekly community challenges (communitychallenge_refresh.php,
// communitychallenge_complete.php) + read models for the hub and the feed.
import type { CommunityWeek } from "@hype/contracts/challenges";
import type { mongoose } from "@hype/db";
import {
	ActivityModel,
	COMMUNITY_CHALLENGE_REWARD_ITEM_LEGACY_ID,
	CommunityChallengeContributionModel,
	CommunityChallengeModel,
	CommunityChallengeWeekModel,
	ProfileModel,
	StoreItemModel,
} from "@hype/db";
import { randomInt } from "@hype/db/lib/fair";
import { withTransaction } from "@hype/db/lib/tx";

import { recordFound } from "../inventory/found";
import { grantItemToMany } from "../inventory/items";

import { announce } from "./discord";
import { nextWednesday, percent } from "./rules";
import { userViews } from "./views";

type Id = mongoose.Types.ObjectId;

export type CommunityWeekView = CommunityWeek;

const TOP_CONTRIBUTORS = 10;
const REWARD_MESSAGE =
	"You have received a legendary chest for participating and helping to complete this week's community challenge. Next week's reward may be different.";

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
		| "startedAt"
		| "status"
		| "week"
	>
): Promise<CommunityWeekView> {
	const [challenge, participants, top] = await Promise.all([
		CommunityChallengeModel.findById(week.challengeId, { name: 1 }).lean(),
		CommunityChallengeContributionModel.countDocuments({ weekId: week._id }),
		CommunityChallengeContributionModel.find(
			{ weekId: week._id },
			{ points: 1, userId: 1 }
		)
			.sort({ points: -1, _id: 1 })
			.limit(TOP_CONTRIBUTORS)
			.lean(),
	]);
	const users = await userViews(top.map((t) => t.userId));
	return {
		challengeName: challenge?.name ?? "Community Challenge",
		completedAt: week.completedAt ? week.completedAt.toISOString() : null,
		expiresAt: week.expiresAt.toISOString(),
		goal: week.goal,
		id: String(week._id),
		participants,
		percent: percent(week.progress, week.goal),
		progress: week.progress,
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

export async function communityWeekByNumber(weekNumber: number) {
	const week = await CommunityChallengeWeekModel.findOne({
		week: weekNumber,
	}).lean();
	return week ? toView(week) : null;
}

/** Most recent weeks (newest first) for the history strip. */
export async function recentCommunityWeeks(limit = 8) {
	const weeks = await CommunityChallengeWeekModel.find({})
		.sort({ week: -1 })
		.limit(limit)
		.lean();
	const names = await CommunityChallengeModel.find(
		{ _id: { $in: weeks.map((w) => w.challengeId) } },
		{ name: 1 }
	).lean();
	const byId = new Map(names.map((n) => [String(n._id), n.name]));
	return weeks.map((w) => ({
		challengeName: byId.get(String(w.challengeId)) ?? "Community Challenge",
		completedAt: w.completedAt ? w.completedAt.toISOString() : null,
		goal: w.goal,
		id: String(w._id),
		percent: percent(w.progress, w.goal),
		progress: w.progress,
		status: w.status,
		week: w.week,
	}));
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
		description: `**${picked.name} (${picked.points.toLocaleString("en-US")})**\nA new community challenge has started.`,
		thumbnail: "https://media2.giphy.com/media/26DNj3iQi58mrvTDW/giphy.gif",
		title: `Community Challenge — Week ${weekNumber}`,
	});
	return { created: true, week: weekNumber, weekId: String(weekId) };
}

export type CompleteResult =
	| { completed: false; reason: "no-week" | "not-reached" | "already" }
	| { completed: true; rewarded: number; week: number };

/**
 * Complete the current week when its progress reached the goal: every
 * participant gets one Legendary chest (store item 2518) and a notification,
 * the week is marked completed and announced. One transaction; the week is
 * claimed with a conditional update so running twice rewards nobody twice.
 */
export async function completeCommunityChallenge(
	now = new Date()
): Promise<CompleteResult> {
	const current = await CommunityChallengeWeekModel.findOne({
		expiresAt: { $gte: now },
	})
		.sort({ week: -1 })
		.lean();
	if (!current) {
		return { completed: false, reason: "no-week" };
	}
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
	const title = `Community Challenge — Week ${current.week}`;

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
		const contributions = await CommunityChallengeContributionModel.find(
			{ rewardedAt: null, weekId: current._id },
			{ steamId: 1, userId: 1 }
		)
			.session(session)
			.lean();
		// Resolve accounts for contributors recorded by steamid only.
		const missing = contributions
			.filter((c) => !c.userId)
			.map((c) => c.steamId);
		const profiles = missing.length
			? await ProfileModel.find(
					{ steamId: { $in: missing } },
					{ steamId: 1, userId: 1 }
				)
					.session(session)
					.lean()
			: [];
		const bySteam = new Map(profiles.map((p) => [p.steamId, p.userId]));
		const recipients = new Map<string, { steamId: string; userId: Id }>();
		for (const c of contributions) {
			const userId = (c.userId ?? bySteam.get(c.steamId)) as Id | undefined;
			if (userId) {
				recipients.set(String(userId), { steamId: c.steamId, userId });
			}
		}
		const list = [...recipients.values()];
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
						message: REWARD_MESSAGE,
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
			{ rewardedAt: null, weekId: current._id },
			{ $set: { rewardedAt: now } },
			{ session }
		);
		// Legacy activity post type 17 (community challenge completed).
		await ActivityModel.create(
			[
				{
					createdAt: now,
					payload: {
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
		description: `**${challenge?.name ?? "Community Challenge"} (${(challenge?.points ?? current.goal).toLocaleString("en-US")})**\nThe community challenge for this week has been completed. Everyone who contributed to the challenge has been rewarded.`,
		thumbnail: "https://emoji.gg/assets/emoji/8777_Approval.gif",
		title: `Community Challenge Complete — Week ${current.week}`,
	});
	return { completed: true, rewarded: result, week: current.week };
}

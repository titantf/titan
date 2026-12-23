// Per-challenge and per-set progress of every player
// (load_challenge_leaderboards.php).
import type {
	ChallengeLeaderboard,
	ChallengeLeaderboardRow,
	SetLeaderboard,
	SetLeaderboardRow,
} from "@hype/contracts/challenges";
import {
	ChallengeModel,
	ChallengeSetModel,
	type mongoose,
	UserChallengeModel,
	type UserChallengeStatus,
} from "@hype/db";

import { ChallengeError } from "./errors";
import { isUnlocked, percent, unescapeNewlines, unlockTime } from "./rules";
import { userViews } from "./views";

type Id = mongoose.Types.ObjectId;

/**
 * Rows returned per leaderboard (legacy returned every row). The ordering is
 * done in the database before the cap so the top of the ranking is always
 * complete; `participants` reports how many players there are in total.
 */
export const LEADERBOARD_MAX_ROWS = 500;

export type {
	ChallengeLeaderboard,
	ChallengeLeaderboardRow,
	Leaderboard,
	SetLeaderboard,
	SetLeaderboardRow,
} from "@hype/contracts/challenges";

export interface LeaderboardOptions {
	limit?: number;
	now?: Date;
}

interface LeaderboardDoc {
	completedAt: Date | null;
	pinned: boolean;
	progress: number;
	receivedAt: Date;
	status: UserChallengeStatus;
	userId: Id;
}

const time = (d: Date | null | undefined) => (d ? d.getTime() : 0);

/**
 * Rows ordered like the legacy DataTable: pinned asc, status desc,
 * completed asc, time taken asc.
 */
export async function challengeLeaderboard(
	challengeId: Id | string,
	{ limit = LEADERBOARD_MAX_ROWS, now = new Date() }: LeaderboardOptions = {}
): Promise<ChallengeLeaderboard> {
	const challenge = await ChallengeModel.findById(challengeId).lean();
	const set = challenge
		? await ChallengeSetModel.findById(challenge.setId).lean()
		: null;
	// Hidden ("???") challenges and disabled/unreleased sets stay hidden.
	if (
		!(challenge && set && isUnlocked(set, now)) ||
		unlockTime(challenge.unlockAt) >= now.getTime()
	) {
		throw new ChallengeError("NOT_FOUND", { message: "Goal not found" });
	}
	// Legacy DataTable order, done in Mongo before the cap. Status strings sort
	// alphabetically as active < completed < disabled, so `status: -1` matches
	// the legacy numeric "status desc".
	const match = { challengeId: challenge._id };
	const [rows, participants] = await Promise.all([
		UserChallengeModel.aggregate<LeaderboardDoc>([
			{ $match: match },
			{
				$addFields: {
					timeTaken: {
						$cond: [
							{
								$and: [
									{ $eq: ["$status", "completed"] },
									{ $ne: [{ $ifNull: ["$completedAt", null] }, null] },
								],
							},
							{ $subtract: ["$completedAt", "$receivedAt"] },
							0,
						],
					},
				},
			},
			{
				$sort: {
					pinned: 1,
					status: -1,
					completedAt: 1,
					timeTaken: 1,
					_id: 1,
				},
			},
			{ $limit: limit },
		]),
		UserChallengeModel.countDocuments(match),
	]);
	const users = await userViews(rows.map((r) => r.userId));
	const out = rows.map((r): ChallengeLeaderboardRow => {
		const { status } = r;
		const done = status === "completed" && r.completedAt;
		return {
			completedAt: done ? (r.completedAt as Date).toISOString() : null,
			percent: percent(r.progress, challenge.points),
			pinned: r.pinned,
			points: challenge.points,
			progress: r.progress,
			receivedAt: r.receivedAt.toISOString(),
			status,
			timeTakenSeconds: done
				? Math.max(
						0,
						Math.round((time(r.completedAt) - time(r.receivedAt)) / 1000)
					)
				: null,
			user: users.get(String(r.userId)) ?? null,
		};
	});
	return {
		description: unescapeNewlines(challenge.description ?? ""),
		id: String(challenge._id),
		name: challenge.name,
		participants,
		rows: out,
		type: "challenge",
	};
}

/**
 * Completed challenges that finish a set: the reward requirement of an
 * "any N of M" set (#1057), else every challenge (0 is all, -1 is no set
 * reward, and 1 is the legacy per-challenge marker, see rules.ts).
 */
export function setFinishTarget(requirement: number, total: number): number {
	return requirement > 1 && requirement < total ? requirement : total;
}

/**
 * One row per player that has any challenge of the set: completed / total
 * challenges. Ordered like legacy: status asc, progress desc, started asc.
 */
export async function setLeaderboard(
	setId: Id | string,
	{ limit = LEADERBOARD_MAX_ROWS, now = new Date() }: LeaderboardOptions = {}
): Promise<SetLeaderboard> {
	const set = await ChallengeSetModel.findById(setId).lean();
	if (!(set && isUnlocked(set, now))) {
		throw new ChallengeError("NOT_FOUND", {
			message: "Campaign contract not found",
		});
	}
	const total = await ChallengeModel.countDocuments({ setId: set._id });
	const target = setFinishTarget(set.rewardRequirement ?? 0, total);
	// Legacy order (in progress first, then progress desc, started asc), done in
	// Mongo before the cap so completed / top players are never cut off.
	const [result] = await UserChallengeModel.aggregate<{
		count: { n: number }[];
		rows: { _id: Id; completed: number; receivedAt: Date }[];
	}>([
		{ $match: { setId: set._id } },
		{
			$group: {
				_id: "$userId",
				completed: {
					$sum: { $cond: [{ $eq: ["$status", "completed"] }, 1, 0] },
				},
				receivedAt: { $min: "$receivedAt" },
			},
		},
		{
			$facet: {
				count: [{ $count: "n" }],
				rows: [
					{
						$addFields: {
							finished: { $gte: ["$completed", target] },
						},
					},
					{ $sort: { finished: 1, completed: -1, receivedAt: 1, _id: 1 } },
					{ $limit: limit },
				],
			},
		},
	]);
	const grouped = result?.rows ?? [];
	const participants = result?.count[0]?.n ?? 0;
	const users = await userViews(grouped.map((g) => g._id));
	const rows = grouped.map(
		(g): SetLeaderboardRow => ({
			completed: g.completed,
			percent: percent(g.completed, total),
			receivedAt: g.receivedAt.toISOString(),
			status: g.completed >= target ? "completed" : "in_progress",
			total,
			user: users.get(String(g._id)) ?? null,
		})
	);
	return {
		description: unescapeNewlines(set.description ?? ""),
		id: String(set._id),
		name: set.name,
		participants,
		rows,
		type: "set",
	};
}

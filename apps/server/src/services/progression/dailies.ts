// Work package: progression — daily activity rewards.
//
// Legacy: collect_daily{visit,comment,like,post,forumthread,forumcomment,forumreact}.php
// + the "Daily Tasks" modal on home.php / forum.php.
//
// Rules (exact legacy numbers):
// - each task can be claimed when `now - lastClaim > 86400s`;
// - visit 10 gems, comment 3, like 1, forum thread 20, forum comment 3,
//   forum react 2;
// - post (activity streak): gems = activityStreak * 10 computed BEFORE the
//   increment, then streak = streak + 1, wrapping 7 → 1. A streak of 0 yields 0
//   gems (legacy quirk, kept); missed days do not reset the streak.
//
// Security fixes vs legacy:
// - the claim is one atomic conditional update (no check-then-update race);
// - the gem credit goes through the wallet inside the same transaction;
// - non-visit tasks require proof that the action happened: either the owning
//   package calls `awardDailyTask` server-side when the action succeeds, or the
//   REST claim finds a matching `Activity` by the user since the last claim.
import { DomainError } from "@hype/contracts/errors";
import type { mongoose } from "@hype/db";
import { ActivityModel, ProfileModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import { credit } from "@hype/db/lib/wallet";

export const DAILY_COOLDOWN_MS = 86_400 * 1000;
export const STREAK_MAX_DAY = 7;
export const STREAK_GEMS_PER_DAY = 10;

export const DAILY_TASKS = [
	"visit",
	"comment",
	"like",
	"post",
	"forumThread",
	"forumComment",
	"forumReact",
] as const;
export type DailyTask = (typeof DAILY_TASKS)[number];

export interface DailyTaskDefinition {
	/** Fixed gem reward; `null` for the streak task (activityStreak × 10). */
	gems: number | null;
	/** Hint shown under the title (legacy wording). */
	hint: string;
	/** Where the action happens (UI deep link). */
	href: string;
	/** True when the reward can be claimed with a button (no action needed). */
	manual: boolean;
	scope: "site" | "forum";
	title: string;
}

export const DAILY_TASK_DEFS: Record<DailyTask, DailyTaskDefinition> = {
	comment: {
		gems: 3,
		hint: "Comment on a post to collect 3 gems",
		href: "/activity",
		manual: false,
		scope: "site",
		title: "Leave a Comment",
	},
	forumComment: {
		gems: 3,
		hint: "Comment on a forum thread to collect 3 gems",
		href: "/forum",
		manual: false,
		scope: "forum",
		title: "Leave a Forum Comment",
	},
	forumReact: {
		gems: 2,
		hint: "React to a forum thread to collect 2 gems",
		href: "/forum",
		manual: false,
		scope: "forum",
		title: "React to a Forum Thread",
	},
	forumThread: {
		gems: 20,
		hint: "Create a forum thread to collect 20 gems",
		href: "/forum",
		manual: false,
		scope: "forum",
		title: "Create a Forum Thread",
	},
	like: {
		gems: 1,
		hint: "Like a post to collect 1 gem",
		href: "/activity",
		manual: false,
		scope: "site",
		title: "Like a Post",
	},
	post: {
		gems: null,
		hint: "Make a post to collect your streak reward",
		href: "/activity",
		manual: false,
		scope: "site",
		title: "Make a Post",
	},
	visit: {
		gems: 10,
		hint: "Claim 10 gems for visiting the website",
		href: "/dailies",
		manual: true,
		scope: "site",
		title: "Visit Website",
	},
};

/**
 * `Activity.type` values that prove a task was done (for the REST claim of
 * non-manual tasks). Packages that write activities for these actions should
 * use one of these types — or, better, call `awardDailyTask` directly.
 */
export const DAILY_ACTIVITY_TYPES: Record<
	Exclude<DailyTask, "visit">,
	readonly string[]
> = {
	comment: ["social.comment", "post.comment"],
	forumComment: ["forum.comment", "forum.reply"],
	forumReact: ["forum.react", "forum.reaction"],
	forumThread: ["forum.thread"],
	like: ["social.like", "post.like"],
	post: ["social.post", "post.create"],
};

/** Gems for the streak task given the streak BEFORE the claim (legacy formula). */
export const streakGems = (streakBefore: number): number =>
	Math.max(0, streakBefore) * STREAK_GEMS_PER_DAY;

/** Next streak value after a claim: +1, wrapping past 7 back to 1. */
export const nextStreak = (streakBefore: number): number =>
	streakBefore + 1 > STREAK_MAX_DAY ? 1 : streakBefore + 1;

/** The 3 "pearls" the legacy widget shows for a given (post-claim) streak. */
export function streakPearls(
	streak: number
): { day: number; done: boolean; gems: number }[] {
	const day = (d: number) => ({
		day: d,
		done: false,
		gems: d * STREAK_GEMS_PER_DAY,
	});
	if (streak <= 1) {
		return [{ ...day(1), done: streak === 1 }, day(2), day(3)];
	}
	if (streak === 2) {
		return [{ ...day(1), done: true }, day(2), day(3)];
	}
	if (streak >= STREAK_MAX_DAY) {
		return [{ ...day(6), done: true }, day(7), day(1)];
	}
	return [{ ...day(streak - 1), done: true }, day(streak), day(streak + 1)];
}

export interface DailyProfileLike {
	activityStreak?: number | null;
	daily?: Partial<Record<DailyTask, Date | string | null>> | null;
}

export interface DailyTaskStatus {
	available: boolean;
	gems: number;
	key: DailyTask;
	lastClaimedAt: string | null;
	resetsAt: string | null;
}

const lastOf = (profile: DailyProfileLike, task: DailyTask): Date | null => {
	const raw = profile.daily?.[task];
	return raw ? new Date(raw) : null;
};

export const isClaimable = (last: Date | null, now: Date): boolean =>
	!last || now.getTime() - last.getTime() > DAILY_COOLDOWN_MS;

/** Status of every daily task for a profile (`gems` = what a claim pays now). */
export function dailyStatus(
	profile: DailyProfileLike,
	now = new Date()
): DailyTaskStatus[] {
	const streak = profile.activityStreak ?? 0;
	return DAILY_TASKS.map((key) => {
		const last = lastOf(profile, key);
		const available = isClaimable(last, now);
		return {
			available,
			gems: DAILY_TASK_DEFS[key].gems ?? streakGems(streak),
			key,
			lastClaimedAt: last ? last.toISOString() : null,
			resetsAt:
				last && !available
					? new Date(last.getTime() + DAILY_COOLDOWN_MS).toISOString()
					: null,
		};
	});
}

export class DailyError extends DomainError {
	declare readonly code: "ON_COOLDOWN" | "NOT_COMPLETED" | "PROFILE_NOT_FOUND";
	readonly resetsAt?: Date;
	constructor(code: DailyError["code"], message: string, resetsAt?: Date) {
		super(
			code === "PROFILE_NOT_FOUND" ? 404 : 409,
			code,
			message,
			resetsAt ? { resetsAt } : undefined
		);
		this.name = "DailyError";
		this.resetsAt = resetsAt;
	}
}

export interface DailyClaimResult {
	gems: number;
	/** Streak after the claim (only for `post`). */
	streak?: number;
	task: DailyTask;
}

type UserId = string | mongoose.Types.ObjectId;
type ClientSession = mongoose.ClientSession;

/**
 * Atomically claim a daily task and credit its gems. Throws `DailyError`
 * ("ON_COOLDOWN") when it was claimed less than 24h ago. Safe under
 * concurrency: the cooldown gate and the timestamp write are one conditional
 * update, so at most one of N parallel claims succeeds.
 *
 * Call this from other packages' routes (server-side) right after the action
 * succeeds (e.g. social: post created → `awardDailyTask(userId, "post")`).
 */
export function awardDailyTask(
	userId: UserId,
	task: DailyTask,
	options: { now?: Date; session?: ClientSession | null } = {}
): Promise<DailyClaimResult> {
	const now = options.now ?? new Date();
	const cutoff = new Date(now.getTime() - DAILY_COOLDOWN_MS);
	const field = `daily.${task}`;
	return withTransaction(
		async (session) => {
			const gate = {
				$or: [{ [field]: null }, { [field]: { $lt: cutoff } }],
				userId,
			};
			let gems: number;
			let streak: number | undefined;
			if (task === "post") {
				// Pipeline update: read the old streak and write the new one atomically.
				const before = await ProfileModel.findOneAndUpdate(
					gate,
					[
						{
							$set: {
								activityStreak: {
									$cond: [
										{
											$gt: [
												{ $add: [{ $ifNull: ["$activityStreak", 0] }, 1] },
												STREAK_MAX_DAY,
											],
										},
										1,
										{ $add: [{ $ifNull: ["$activityStreak", 0] }, 1] },
									],
								},
								[field]: now,
							},
						},
					],
					{
						projection: { activityStreak: 1 },
						returnDocument: "before",
						session,
						updatePipeline: true,
					}
				).lean<{ activityStreak?: number }>();
				if (!before) {
					throw await cooldownError(userId, task, session);
				}
				const old = before.activityStreak ?? 0;
				gems = streakGems(old);
				streak = nextStreak(old);
			} else {
				const updated = await ProfileModel.findOneAndUpdate(
					gate,
					{ $set: { [field]: now } },
					{ projection: { _id: 1 }, session }
				).lean();
				if (!updated) {
					throw await cooldownError(userId, task, session);
				}
				gems = DAILY_TASK_DEFS[task].gems ?? 0;
			}
			if (gems > 0) {
				await credit(userId, "gems", gems, {
					meta: { task },
					reason: `progression.daily.${task}`,
					// One claim per task per cooldown window: the claim timestamp
					// identifies it (it is also written to `Profile.daily.<task>`).
					ref: { id: `${task}:${now.toISOString()}`, type: "DailyTask" },
					session,
				});
			}
			return { gems, streak, task };
		},
		{ session: options.session }
	);
}

async function cooldownError(
	userId: UserId,
	task: DailyTask,
	session: ClientSession
): Promise<DailyError> {
	const profile = await ProfileModel.findOne(
		{ userId },
		{ daily: 1 },
		{ session }
	).lean<DailyProfileLike>();
	if (!profile) {
		return new DailyError("PROFILE_NOT_FOUND", "Profile not found");
	}
	const last = lastOf(profile, task);
	return new DailyError(
		"ON_COOLDOWN",
		"You already collected this reward today",
		last ? new Date(last.getTime() + DAILY_COOLDOWN_MS) : undefined
	);
}

/**
 * REST claim: `visit` is claimable directly; other tasks only when an Activity
 * proving the action exists since the last claim (and within 24h).
 */
export async function claimDailyTask(
	userId: UserId,
	task: DailyTask,
	options: { now?: Date } = {}
): Promise<DailyClaimResult> {
	const now = options.now ?? new Date();
	if (task !== "visit") {
		const profile = await ProfileModel.findOne(
			{ userId },
			{ daily: 1 }
		).lean<DailyProfileLike>();
		if (!profile) {
			throw new DailyError("PROFILE_NOT_FOUND", "Profile not found");
		}
		const last = lastOf(profile, task);
		const windowStart = new Date(now.getTime() - DAILY_COOLDOWN_MS);
		const since = last && last > windowStart ? last : windowStart;
		const proof = await ActivityModel.exists({
			actorId: userId,
			createdAt: { $gt: since },
			type: { $in: DAILY_ACTIVITY_TYPES[task] },
		});
		if (!proof) {
			// Report a cooldown first if that is the reason.
			if (!isClaimable(last, now)) {
				throw new DailyError(
					"ON_COOLDOWN",
					"You already collected this reward today",
					last ? new Date(last.getTime() + DAILY_COOLDOWN_MS) : undefined
				);
			}
			throw new DailyError(
				"NOT_COMPLETED",
				"Complete the task first, then the reward is collected automatically"
			);
		}
	}
	return awardDailyTask(userId, task, { now });
}

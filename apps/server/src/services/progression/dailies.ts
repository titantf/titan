// Work package: progression — daily activity rewards.
//
// Legacy: collect_daily{visit,comment,like,post,forumthread,forumcomment,forumreact}.php
// + the "Daily Tasks" modal on home.php / forum.php.
//
// Rules (exact legacy numbers):
// - each task can be claimed when `now - lastClaim > 86400s`;
// - visit 10 gems, comment 3, like 1, forum thread 20, forum comment 3,
//   forum react 2; arcade 5 (new, #989: the first validated arcade play,
//   paid server-side by services/arcade/play-reward.ts);
// - post (activity streak): gems = activityStreak * 10 computed BEFORE the
//   increment, then streak = streak + 1, wrapping 7 → 1. A streak of 0 yields 0
//   gems (legacy quirk, kept); missed days do not reset the streak. The post
//   that pays day 7 also gives an Uncommon chest (#152, ./streak-chest.ts);
// - steamGroup (#154): members of our Steam group, once per UTC day (not 24h),
//   more with Titan+; amounts in ./steam-group-reward.ts.
//
// Security fixes vs legacy:
// - the claim is one atomic conditional update (no check-then-update race);
// - the gem credit goes through the wallet inside the same transaction;
// - non-visit tasks require proof that the action happened: either the owning
//   package calls `awardDailyTask` server-side when the action succeeds, or the
//   REST claim finds a matching `Activity` by the user since the last claim.
import { DomainError, type ErrorStatus } from "@hype/contracts/errors";
import type { SteamGroupState } from "@hype/contracts/progression";
import { DAY_MS, nextUtcDay } from "@hype/contracts/utc-day";
import { ActivityModel, type mongoose, ProfileModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import { credit } from "@hype/db/lib/wallet";

import { steamGroupState } from "../commerce/steam-group";
import {
	STEAM_GROUP_GEMS,
	STEAM_GROUP_REFUSALS,
	steamGroupGems,
} from "./steam-group-reward";
import { grantStreakChest, STREAK_CHEST } from "./streak-chest";

export const DAILY_COOLDOWN_MS = 86_400 * 1000;
export const STREAK_MAX_DAY = 7;
export const STREAK_GEMS_PER_DAY = 10;

export const DAILY_TASKS = [
	"visit",
	"steamGroup",
	"comment",
	"like",
	"post",
	"arcade",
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
	arcade: {
		gems: 5,
		hint: "Play an arcade game to collect 5 gems",
		href: "/arcade",
		manual: false,
		scope: "site",
		title: "Play the arcade",
	},
	comment: {
		gems: 3,
		hint: "Comment on a post to collect 3 gems",
		href: "/activity",
		manual: false,
		scope: "site",
		title: "Leave a comment",
	},
	forumComment: {
		gems: 3,
		hint: "Comment on a forum thread to collect 3 gems",
		href: "/forum",
		manual: false,
		scope: "forum",
		title: "Leave a forum comment",
	},
	forumReact: {
		gems: 2,
		hint: "React to a forum thread to collect 2 gems",
		href: "/forum",
		manual: false,
		scope: "forum",
		title: "React to a forum thread",
	},
	forumThread: {
		gems: 20,
		hint: "Create a forum thread to collect 20 gems",
		href: "/forum",
		manual: false,
		scope: "forum",
		title: "Create a forum thread",
	},
	like: {
		gems: 1,
		hint: "Like a post to collect 1 gem",
		href: "/activity",
		manual: false,
		scope: "site",
		title: "Like a post",
	},
	post: {
		gems: null,
		hint: "Make a post to collect your streak reward",
		href: "/activity",
		manual: false,
		scope: "site",
		title: "Make a post",
	},
	steamGroup: {
		gems: STEAM_GROUP_GEMS.member,
		hint: `Members of our Steam group get ${STEAM_GROUP_GEMS.member} gems a day, ${STEAM_GROUP_GEMS.plus} with Titan+`,
		href: "/dailies",
		manual: true,
		scope: "site",
		title: "Steam group",
	},
	visit: {
		gems: 10,
		hint: "Claim 10 gems for visiting the website",
		href: "/dailies",
		manual: true,
		scope: "site",
		title: "Visit the website",
	},
};

/**
 * `Activity.type` values that prove a task was done (for the REST claim of
 * non-manual tasks). Packages that write activities for these actions should
 * use one of these types — or, better, call `awardDailyTask` directly.
 */
export const DAILY_ACTIVITY_TYPES: Record<
	Exclude<DailyTask, "steamGroup" | "visit">,
	readonly string[]
> = {
	// Paid only by the play itself (awardDailyTask), never by a REST claim.
	arcade: [],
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

/** One day of the streak as the page shows it; the last one has the chest too. */
export interface StreakPearl {
	chest?: { name: string; quality: string };
	day: number;
	done: boolean;
	gems: number;
}

/**
 * The 3 "pearls" the widget shows for a given (post-claim) streak. The first
 * open one is what the next post pays (`streakGems`). The very first post only
 * starts the streak, so it shows no gems and day 1 is still open after it.
 */
export function streakPearls(streak: number): StreakPearl[] {
	const day = (d: number): StreakPearl => ({
		day: d,
		done: false,
		gems: d * STREAK_GEMS_PER_DAY,
		...(d === STREAK_MAX_DAY ? { chest: { ...STREAK_CHEST } } : {}),
	});
	if (streak < 1) {
		return [{ ...day(1), gems: 0 }, day(2), day(3)];
	}
	if (streak === 1) {
		return [day(1), day(2), day(3)];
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
	/** Titan+ gets more for the Steam group. */
	plusUntil?: Date | null;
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

/** A claim before this moment no longer blocks the next one. */
const claimCutoff = (task: DailyTask, now: Date): Date =>
	task === "steamGroup"
		? new Date(nextUtcDay(now).getTime() - DAY_MS)
		: new Date(now.getTime() - DAILY_COOLDOWN_MS);

/** When a task collected at `last` opens again. */
const opensAt = (task: DailyTask, last: Date): Date =>
	task === "steamGroup"
		? nextUtcDay(last)
		: new Date(last.getTime() + DAILY_COOLDOWN_MS);

const isClaimable = (task: DailyTask, last: Date | null, now: Date): boolean =>
	!last || last < claimCutoff(task, now);

/** What a task pays this profile now; `null` for the streak task. */
const taskGems = (
	task: DailyTask,
	profile: DailyProfileLike,
	now: Date
): number | null =>
	task === "steamGroup"
		? steamGroupGems(profile.plusUntil, now)
		: DAILY_TASK_DEFS[task].gems;

/** Status of every daily task for a profile (`gems` = what a claim pays now). */
export function dailyStatus(
	profile: DailyProfileLike,
	now = new Date()
): DailyTaskStatus[] {
	const streak = profile.activityStreak ?? 0;
	return DAILY_TASKS.map((key) => {
		const last = lastOf(profile, key);
		const available = isClaimable(key, last, now);
		return {
			available,
			gems: taskGems(key, profile, now) ?? streakGems(streak),
			key,
			lastClaimedAt: last ? last.toISOString() : null,
			resetsAt: last && !available ? opensAt(key, last).toISOString() : null,
		};
	});
}

const ERROR_STATUS = {
	NOT_COMPLETED: 409,
	NOT_IN_GROUP: 403,
	ON_COOLDOWN: 409,
	PROFILE_NOT_FOUND: 404,
	STEAM_GROUPS_HIDDEN: 403,
	STEAM_UNAVAILABLE: 503,
} as const satisfies Record<string, ErrorStatus>;

export class DailyError extends DomainError {
	declare readonly code: keyof typeof ERROR_STATUS;
	readonly resetsAt?: Date;
	constructor(code: DailyError["code"], message: string, resetsAt?: Date) {
		super(
			ERROR_STATUS[code],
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
type GroupStateReader = (
	steamId: string | null | undefined
) => Promise<SteamGroupState>;

/**
 * Atomically claim a daily task and credit its gems. Throws `DailyError`
 * ("ON_COOLDOWN") when it was claimed less than 24h ago (`steamGroup`: this
 * UTC day; the caller checks the membership, see claimDailyTask). Safe under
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
	const cutoff = claimCutoff(task, now);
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
						projection: { activityStreak: 1, steamId: 1, userId: 1 },
						returnDocument: "before",
						session,
						updatePipeline: true,
					}
				).lean<{
					activityStreak?: number;
					steamId: string;
					userId: mongoose.Types.ObjectId;
				}>();
				if (!before) {
					throw await cooldownError(userId, task, session);
				}
				const old = before.activityStreak ?? 0;
				gems = streakGems(old);
				streak = nextStreak(old);
				if (old === STREAK_MAX_DAY) {
					await grantStreakChest(before, now, session);
				}
			} else {
				const updated = await ProfileModel.findOneAndUpdate(
					gate,
					{ $set: { [field]: now } },
					{ projection: { plusUntil: 1 }, session }
				).lean<DailyProfileLike>();
				if (!updated) {
					throw await cooldownError(userId, task, session);
				}
				gems = taskGems(task, updated, now) ?? 0;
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

const onCooldown = (task: DailyTask, last: Date | null): DailyError =>
	new DailyError(
		"ON_COOLDOWN",
		"You already collected this reward today",
		last ? opensAt(task, last) : undefined
	);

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
	return onCooldown(task, lastOf(profile, task));
}

/** Throws unless the group reward is open today and Steam says "member". */
async function requireSteamGroup(
	userId: UserId,
	now: Date,
	groupState: GroupStateReader
): Promise<void> {
	const profile = await ProfileModel.findOne(
		{ userId },
		{ daily: 1, steamId: 1 }
	).lean<DailyProfileLike & { steamId?: string }>();
	if (!profile) {
		throw new DailyError("PROFILE_NOT_FOUND", "Profile not found");
	}
	const last = lastOf(profile, "steamGroup");
	if (!isClaimable("steamGroup", last, now)) {
		throw onCooldown("steamGroup", last);
	}
	const state = await groupState(profile.steamId);
	if (state !== "member") {
		const { code, message } = STEAM_GROUP_REFUSALS[state];
		throw new DailyError(code, message);
	}
}

/**
 * REST claim: `visit` is claimable directly, `steamGroup` by members of our
 * Steam group; other tasks only when an Activity proving the action exists
 * since the last claim (and within 24h).
 */
export async function claimDailyTask(
	userId: UserId,
	task: DailyTask,
	options: { groupState?: GroupStateReader; now?: Date } = {}
): Promise<DailyClaimResult> {
	const now = options.now ?? new Date();
	if (task === "steamGroup") {
		await requireSteamGroup(userId, now, options.groupState ?? steamGroupState);
	} else if (task !== "visit") {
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
			if (!isClaimable(task, last, now)) {
				throw onCooldown(task, last);
			}
			throw new DailyError(
				"NOT_COMPLETED",
				"Complete the task first, then the reward is collected automatically"
			);
		}
	}
	return awardDailyTask(userId, task, { now });
}

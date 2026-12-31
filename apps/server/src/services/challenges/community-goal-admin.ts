// Staff side of the weekly community goal (#1284): the numbers behind it, a
// number for this week only, a fixed goal or share for a contract, the bonus
// its goal unlocks (#335), and the stages of Overtime (#1970).
import {
	type CommunityBonus,
	communityBonusHours,
	communityBonusText,
} from "@hype/contracts/community-bonus";
import type {
	CommunityGoalAdmin,
	CommunityOvertimeInput,
	CommunityPoolBonusInput,
	CommunityPoolGoalInput,
	CommunityWeekGoalInput,
	PlannedCommunityGoal,
} from "@hype/contracts/community-goals";
import type { CommunityOvertimeStage } from "@hype/contracts/community-overtime";
import {
	CONTRACTS_CONFIG_KEY,
	CommunityChallengeModel,
	CommunityChallengeWeekModel,
	ContractsConfigModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { logStaffAction, type StaffActor } from "../admin/logs";

import { completeCommunityWeek } from "./community";
import { bonusOf } from "./community-bonus";
import { type GoalData, planGoal, weekName } from "./community-goal";
import {
	GOAL_FIELDS,
	planFromStart,
	planWeekGoal,
	readGoalData,
} from "./community-goal-data";
import {
	nextOvertimeStages,
	overtimeStagesOf,
} from "./community-overtime-view";
import { ChallengeError } from "./errors";

const WEEK_MS = 7 * 86_400_000;

const runningWeek = (now: Date) =>
	CommunityChallengeWeekModel.findOne({ expiresAt: { $gt: now } })
		.sort({ week: -1 })
		.lean();

const words = (value: number) => value.toLocaleString("en-US");

/** "+100% XP for 24 hours", or "none". */
const bonusWords = (bonus: CommunityBonus | null) =>
	bonus
		? `${communityBonusText(bonus)} for ${communityBonusHours(bonus)}`
		: "none";

const goalWords = (fixedGoal: number | null) =>
	fixedGoal === null ? "an automatic goal" : `a goal of ${words(fixedGoal)}`;

const shareWords = (sharePercent: number | null) =>
	sharePercent === null
		? "a measured share of players"
		: `${sharePercent}% of the players`;

/** A form that does not know what is stored now (#6088). */
const changedMeanwhile = (now: string) =>
	new ChallengeError("EDIT_CONFLICT", {
		message: `${now}. That changed after you opened the form, so nothing was saved. Open it again and check.`,
	});

export async function communityGoalAdmin(
	now = new Date()
): Promise<CommunityGoalAdmin> {
	const [week, stages, contracts] = await Promise.all([
		runningWeek(now),
		nextOvertimeStages(),
		CommunityChallengeModel.find({}, { ...GOAL_FIELDS, disabled: 1 })
			.sort({ disabled: 1, name: 1 })
			.lean(),
	]);
	const data = await readGoalData(
		contracts.map((c) => c._id),
		now,
		new Date(now.getTime() + WEEK_MS)
	);
	const contract = contracts.find(
		(c) => String(c._id) === String(week?.challengeId)
	);
	return {
		current: week
			? {
					bonus: bonusOf(week.bonus),
					completed: week.status === "completed",
					endsAt: week.expiresAt.toISOString(),
					goal: week.goal,
					name: weekName(contract, week.goal),
					numbers: week.goalNumbers ?? null,
					progress: Math.floor(week.progress),
					source: week.goalSource ?? null,
					week: week.week,
				}
			: null,
		overtime: {
			current: week
				? [...overtimeStagesOf(week.overtime?.stages ?? week.overtimeStages)]
				: null,
			next: [...stages],
		},
		pool: contracts.map((c) => {
			const next = planGoal(c, data.get(String(c._id)) as GoalData);
			return {
				bonus: bonusOf(c.bonus),
				enabled: !c.disabled,
				fixedGoal: c.fixedGoal ?? null,
				id: String(c._id),
				name: weekName(c, next.goal),
				next,
				sharePercent: c.sharePercent ?? null,
			};
		}),
	};
}

const planFields = (plan: PlannedCommunityGoal) => ({
	goal: plan.goal,
	goalNumbers: plan.numbers,
	goalSource: plan.source,
});

/**
 * Refuse a goal for this week from a form that shows an older one, and one
 * that is met at once when the form did not say so: that gives the chests and
 * the bonus out for good (#6086).
 */
function checkWeekGoal(
	{ meetsNow, seen }: CommunityWeekGoalInput,
	goal: number,
	stored: { goal: number; progress: number }
) {
	if (seen && seen.goal !== stored.goal) {
		throw changedMeanwhile(
			`The goal of this week is now ${words(stored.goal)}`
		);
	}
	if (meetsNow === false && stored.progress >= goal) {
		throw new ChallengeError("GOAL_MET_NOW", {
			message: `Players already have ${words(Math.floor(stored.progress))} points, so a goal of ${words(goal)} is met at once and everyone who helped gets the chest. Nothing was saved. Press Save again if you want that.`,
		});
	}
}

/**
 * Staff set the goal of the week that runs; null puts it back on what the
 * contract gets by itself. A goal the players already passed is met at once.
 */
export async function setWeekGoal(
	input: CommunityWeekGoalInput,
	actor: StaffActor,
	now = new Date()
): Promise<CommunityGoalAdmin> {
	const week = await runningWeek(now);
	const contract = week
		? await CommunityChallengeModel.findById(
				week.challengeId,
				GOAL_FIELDS
			).lean()
		: null;
	if (!(week && contract)) {
		throw new ChallengeError("NOT_FOUND", {
			message: "No community goal is running.",
		});
	}
	if (input.seen && input.seen.week !== week.week) {
		throw changedMeanwhile(
			`Week ${input.seen.week} is over and week ${week.week} runs now`
		);
	}
	const own = await planWeekGoal(contract, week.startedAt, week.expiresAt);
	const plan: PlannedCommunityGoal =
		input.goal === null ? own : { ...own, goal: input.goal, source: "staff" };
	await withTransaction(async (session) => {
		const before = await CommunityChallengeWeekModel.findOneAndUpdate(
			{ _id: week._id, status: "active" },
			{ $set: planFields(plan) },
			{
				projection: { goal: 1, progress: 1 },
				returnDocument: "before",
				session,
			}
		).lean();
		if (!before) {
			throw new ChallengeError("ALREADY_COMPLETED", {
				message: "This week's goal is already met, so it stays as it is.",
			});
		}
		checkWeekGoal(input, plan.goal, before);
		await logStaffAction(
			actor,
			`changed the community goal of week ${week.week} from ${words(before.goal)} to ${words(plan.goal)}${input.goal === null ? " (automatic)" : ""}: ${input.reason}`,
			{ session }
		);
	});
	await completeCommunityWeek(week._id, now);
	return await communityGoalAdmin(now);
}

/** "50%: 1 uncommon, 100%: 1 rare", for the staff log. */
const stageWords = (stages: readonly CommunityOvertimeStage[]) =>
	stages.map((s) => `${s.share}%: ${s.count} ${s.tier}`).join(", ");

/** The stages of Overtime for every week that starts from now on (#1970). */
export async function setOvertimeStages(
	{ reason, seen, stages }: CommunityOvertimeInput,
	actor: StaffActor,
	now = new Date()
): Promise<CommunityGoalAdmin> {
	await withTransaction(async (session) => {
		const before = await nextOvertimeStages(session);
		if (seen && stageWords(seen) !== stageWords(before)) {
			throw changedMeanwhile(
				`The stages of Overtime are now ${stageWords(before)}`
			);
		}
		await ContractsConfigModel.updateOne(
			{ key: CONTRACTS_CONFIG_KEY },
			{ $set: { communityOvertimeStages: stages } },
			{ session, upsert: true }
		);
		await logStaffAction(
			actor,
			`changed the Overtime stages of the next community goals from ${stageWords(before)} to ${stageWords(stages)}: ${reason}`,
			{ session }
		);
	});
	return await communityGoalAdmin(now);
}

/** A fixed goal or a share of players for a contract, from its next week on. */
export async function setPoolGoal(
	id: string,
	input: CommunityPoolGoalInput,
	actor: StaffActor,
	now = new Date()
): Promise<CommunityGoalAdmin> {
	const { fixedGoal, reason, seen, sharePercent } = input;
	await withTransaction(async (session) => {
		const contract = await CommunityChallengeModel.findOneAndUpdate(
			{ _id: id },
			{ $set: { fixedGoal, sharePercent } },
			{
				projection: { fixedGoal: 1, name: 1, sharePercent: 1 },
				returnDocument: "before",
				session,
			}
		).lean();
		if (!contract) {
			throw new ChallengeError("NOT_FOUND", {
				message: "This community contract does not exist.",
			});
		}
		const goal = contract.fixedGoal ?? null;
		const share = contract.sharePercent ?? null;
		if (seen && (seen.fixedGoal !== goal || seen.sharePercent !== share)) {
			throw changedMeanwhile(
				`This contract now has ${goalWords(goal)} and ${shareWords(share)}`
			);
		}
		await logStaffAction(
			actor,
			`set the community contract "${contract.name}" to ${goalWords(fixedGoal)} and ${shareWords(sharePercent)}: ${reason}`,
			{ session }
		);
	});
	return await communityGoalAdmin(now);
}

/**
 * The boost a contract's goal unlocks, or null for none. It counts for its
 * next weeks, and for the one that runs while that goal is not met.
 */
export async function setPoolBonus(
	id: string,
	{ bonus, reason, seen }: CommunityPoolBonusInput,
	actor: StaffActor,
	now = new Date()
): Promise<CommunityGoalAdmin> {
	await withTransaction(async (session) => {
		const contract = await CommunityChallengeModel.findOneAndUpdate(
			{ _id: id },
			{ $set: { bonus } },
			{ projection: { bonus: 1, name: 1 }, returnDocument: "before", session }
		).lean();
		if (!contract) {
			throw new ChallengeError("NOT_FOUND", {
				message: "This community contract does not exist.",
			});
		}
		const before = bonusWords(bonusOf(contract.bonus));
		if (seen && bonusWords(seen.bonus) !== before) {
			throw changedMeanwhile(`The bonus of this contract is now: ${before}`);
		}
		await CommunityChallengeWeekModel.updateOne(
			{ challengeId: contract._id, expiresAt: { $gt: now }, status: "active" },
			{ $set: { bonus } },
			{ session }
		);
		await logStaffAction(
			actor,
			`set the bonus of the community contract "${contract.name}" to ${bonusWords(bonus)}: ${reason}`,
			{ session }
		);
	});
	return await communityGoalAdmin(now);
}

/**
 * A better goal for the week that runs, once: by the formula for the week
 * from before it, and by its own first days for a contract without a past
 * week. The goal only goes down: players never find the finish moved further
 * away.
 */
export async function planRunningWeek(
	now = new Date()
): Promise<{ from: number; to: number; week: number } | null> {
	const week = await runningWeek(now);
	const source = week?.goalSource ?? null;
	const isOpen = source === null || (source === "pool" && !week?.goalNumbers);
	if (!(week?.status === "active" && isOpen)) {
		return null;
	}
	const contract = await CommunityChallengeModel.findById(
		week.challengeId,
		GOAL_FIELDS
	).lean();
	if (!contract) {
		return null;
	}
	const own =
		source === null
			? await planWeekGoal(contract, week.startedAt, week.expiresAt)
			: null;
	const plan =
		own && own.source !== "pool" ? own : await planFromStart(week, now);
	if (!plan) {
		return null;
	}
	const fields =
		plan.goal < week.goal
			? planFields(plan)
			: { goalNumbers: plan.numbers, goalSource: "pool" };
	const res = await CommunityChallengeWeekModel.updateOne(
		{ _id: week._id, goalSource: source, status: "active" },
		{ $set: fields }
	);
	if (res.modifiedCount === 0) {
		return null;
	}
	await completeCommunityWeek(week._id, now);
	return {
		from: week.goal,
		to: Math.min(plan.goal, week.goal),
		week: week.week,
	};
}

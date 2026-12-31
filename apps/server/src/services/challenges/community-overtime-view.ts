// Overtime of a community week (#1970), read only: its stages, its points, how
// the site and the launcher see it, and its chat lines. What changes a week is
// in ./community-overtime-start.ts and ./community-overtime.ts.
import { communityOvertimeStagesSchema } from "@hype/contracts/community-goals";
import {
	COMMUNITY_OVERTIME_STAGES,
	type CommunityOvertime,
	type CommunityOvertimeStage,
	type CommunityOvertimeTarget,
	communityOvertimeTargets,
	overtimeStagesReached,
	overtimeStageText,
} from "@hype/contracts/community-overtime";
import {
	communityMultiplier,
	communityRewardText,
	multiplyCommunityReward,
} from "@hype/contracts/community-rewards";
import {
	CONTRACTS_CONFIG_KEY,
	ContractsConfigModel,
	type mongoose,
} from "@hype/db";

import { rconSafe } from "../casino/common";

type Id = mongoose.Types.ObjectId;

export interface StoredOvertime {
	closedAt?: Date | null;
	from: number;
	reached: number;
	stages: unknown;
	startedAt: Date;
}

/** What Overtime reads of a week. */
export interface OvertimeWeek {
	_id: Id;
	challengeId: Id;
	expiresAt: Date;
	goal: number;
	overtime?: StoredOvertime | null;
	overtimeStages?: unknown;
	progress: number;
	rewardMultiplier?: number | null;
	rewardsByPlace?: boolean | null;
	week: number;
}

/** Stored stages; the usual ones when none, or no good ones, are stored. */
export function overtimeStagesOf(
	stored: unknown
): readonly CommunityOvertimeStage[] {
	const parsed = communityOvertimeStagesSchema.safeParse(stored);
	return parsed.success ? parsed.data : COMMUNITY_OVERTIME_STAGES;
}

/** The stages of the weeks that start from now on, as staff set them. */
export async function nextOvertimeStages(
	session?: mongoose.ClientSession
): Promise<readonly CommunityOvertimeStage[]> {
	const doc = await ContractsConfigModel.findOne(
		{ key: CONTRACTS_CONFIG_KEY },
		{ communityOvertimeStages: 1 }
	)
		.session(session ?? null)
		.lean<{ communityOvertimeStages?: unknown }>();
	return overtimeStagesOf(doc?.communityOvertimeStages);
}

type Counted = Pick<
	OvertimeWeek,
	"goal" | "overtime" | "progress" | "rewardMultiplier"
>;

export const targetsOf = (week: Counted): CommunityOvertimeTarget[] =>
	communityOvertimeTargets(
		week.goal,
		overtimeStagesOf(week.overtime?.stages),
		communityMultiplier(week.rewardMultiplier)
	);

const pointsOf = (week: Counted): number =>
	week.overtime ? Math.max(0, week.progress - week.overtime.from) : 0;

export const reachedOf = (week: Counted): number =>
	overtimeStagesReached(targetsOf(week), pointsOf(week));

/** Overtime of a week for the site and the launcher; null without it. */
export const overtimeView = (week: Counted): CommunityOvertime | null =>
	week.overtime
		? {
				points: pointsOf(week),
				stages: targetsOf(week),
				startedAt: week.overtime.startedAt.toISOString(),
			}
		: null;

/** A new stage is reached that nobody was paid for yet. */
export const hasNewStage = (week: Counted): boolean =>
	Boolean(week.overtime && !week.overtime.closedAt) &&
	reachedOf(week) > (week.overtime?.reached ?? 0);

/** A player's points of Overtime. */
export const ownOvertimePoints = (row: {
	overtimeBase?: number | null;
	points: number;
}): number => Math.max(0, Math.floor(row.points - (row.overtimeBase ?? 0)));

/* ------------------------------- chat lines ------------------------------- */

const chatName = (name: string) => rconSafe(name).slice(0, 60);

/** The chat line when Overtime starts, as `sm_ga_chat` takes it. */
export const overtimeStartLine = (
	name: string,
	first: CommunityOvertimeTarget | undefined
): string =>
	`{titanpink}Overtime! {titanwhite}The community goal {titanpink}${chatName(name)}{titanwhite} is met, but it goes on.${first ? ` At ${first.points.toLocaleString("en-US")} more points everyone who helps gets ${overtimeStageText(first)}.` : ""}`;

/** The chat line when stages are reached: one line, also for several at once. */
export function overtimeStageLine(
	targets: readonly CommunityOvertimeTarget[],
	before: number,
	reached: number
): string {
	const done = targets.slice(before, reached);
	const next = targets[reached];
	const names =
		done.length > 1
			? `stages ${before + 1} to ${reached} are`
			: `stage ${reached} is`;
	// Times one: chests of the same tier become one number.
	const chests = multiplyCommunityReward(
		{ chests: done.flatMap((t) => t.chests), gems: 0 },
		1
	);
	return `{titanpink}Overtime ${names} reached! {titanwhite}Everyone who helped gets ${communityRewardText(chests)}. ${next ? `Next stage at ${next.points.toLocaleString("en-US")} points.` : "All stages are done."}`;
}

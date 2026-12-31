// The weekly community goal follows the players of the last week (#1284). The
// numbers behind a goal, the staff page that shows them and what staff can
// set: GET and PUT /api/challenges/community/admin.
import { z } from "zod";

import { staffReasonSchema } from "./admin";
import {
	COMMUNITY_BONUS_KINDS,
	COMMUNITY_BONUS_LIMITS,
	type CommunityBonus,
} from "./community-bonus";
import { COMMUNITY_OVERTIME_LIMITS } from "./community-overtime";
import { SEASON_CHEST_TIERS } from "./season-rewards";

/** The bonus a goal unlocks, within its limits (#335). */
export const communityBonusSchema: z.ZodType<CommunityBonus> = z
	.object({
		hours: z
			.number()
			.int()
			.min(COMMUNITY_BONUS_LIMITS.hours.min)
			.max(COMMUNITY_BONUS_LIMITS.hours.max),
		kind: z.enum(COMMUNITY_BONUS_KINDS),
		strength: z.number().int(),
	})
	.refine(
		({ kind, strength }) =>
			strength >= COMMUNITY_BONUS_LIMITS[kind].min &&
			strength <= COMMUNITY_BONUS_LIMITS[kind].max,
		{ message: "The bonus is outside its limits.", path: ["strength"] }
	);

/** The stages of Overtime, the first one first; every share is higher (#1970). */
export const communityOvertimeStagesSchema = z
	.array(
		z.object({
			count: z
				.number()
				.int()
				.min(COMMUNITY_OVERTIME_LIMITS.count.min)
				.max(COMMUNITY_OVERTIME_LIMITS.count.max),
			share: z
				.number()
				.int()
				.min(COMMUNITY_OVERTIME_LIMITS.share.min)
				.max(COMMUNITY_OVERTIME_LIMITS.share.max),
			tier: z.enum(SEASON_CHEST_TIERS),
		})
	)
	.min(COMMUNITY_OVERTIME_LIMITS.stages.min)
	.max(COMMUNITY_OVERTIME_LIMITS.stages.max)
	.refine(
		(stages) =>
			stages.every((s, i) => i === 0 || s.share > (stages[i - 1]?.share ?? 0)),
		{ message: "Every stage needs a higher share than the one before." }
	);

/** A game server holds the goal in 32 bits. */
export const COMMUNITY_GOAL_MAX = 2_000_000_000;

/**
 * Where a goal comes from:
 * - `formula`: the players of the last week;
 * - `fixed`: the number staff set for this contract;
 * - `pool`: the contract's own number, as no past week tells what a player does;
 * - `staff`: the number staff set for this week only;
 * - `start`: the first days of this very week, for a contract without a past one.
 */
export const COMMUNITY_GOAL_SOURCES = [
	"fixed",
	"formula",
	"pool",
	"staff",
	"start",
] as const;
export type CommunityGoalSource = (typeof COMMUNITY_GOAL_SOURCES)[number];

/** What the formula used: players x share x points for each helper. */
export const communityGoalNumbersSchema = z.object({
	/** The formula's answer, rounded to a clean number. */
	goal: z.number().int(),
	/** Held up or down, so a quiet week or a spike gives no silly goal. */
	limited: z.enum(["down", "up"]).nullable(),
	/** What one helper adds in a full week, on average. */
	pointsPerHelper: z.number(),
	/** Players expected this week. */
	players: z.number().int(),
	/** Players really seen in the 7 days before the week. */
	playersSeen: z.number().int(),
	/** The part of the players who help, in percent. */
	sharePercent: z.number(),
	shareSource: z.enum(["default", "measured", "staff"]),
	/** The past weeks of this contract the points come from. */
	weeks: z.array(z.number().int()),
});
export type CommunityGoalNumbers = z.infer<typeof communityGoalNumbersSchema>;

const plannedGoalSchema = z.object({
	goal: z.number().int(),
	numbers: communityGoalNumbersSchema.nullable(),
	source: z.enum(COMMUNITY_GOAL_SOURCES),
});
export type PlannedCommunityGoal = z.infer<typeof plannedGoalSchema>;

/** GET /api/challenges/community/admin */
export const communityGoalAdminSchema = z.object({
	/** The week that runs; `source` is null for one from before the formula. */
	current: z
		.object({
			/** The boost its goal unlocks; null when staff set none (#335). */
			bonus: communityBonusSchema.nullable(),
			completed: z.boolean(),
			endsAt: z.string(),
			goal: z.number(),
			name: z.string(),
			numbers: communityGoalNumbersSchema.nullable(),
			progress: z.number(),
			source: z.enum(COMMUNITY_GOAL_SOURCES).nullable(),
			week: z.number().int(),
		})
		.nullable(),
	/** The stages of Overtime (#1970); missing from an older server. */
	overtime: z
		.object({
			/** The week that runs; null when none does. */
			current: communityOvertimeStagesSchema.nullable(),
			/** Every week that starts from now on. */
			next: communityOvertimeStagesSchema,
		})
		.optional(),
	pool: z.array(
		z.object({
			/** The boost its goal unlocks; null when staff set none (#335). */
			bonus: communityBonusSchema.nullable(),
			enabled: z.boolean(),
			fixedGoal: z.number().int().nullable(),
			id: z.string(),
			name: z.string(),
			/** Its goal if a week began now. */
			next: plannedGoalSchema,
			sharePercent: z.number().nullable(),
		})
	),
});
export type CommunityGoalAdmin = z.infer<typeof communityGoalAdminSchema>;
export type CommunityGoalPoolRow = CommunityGoalAdmin["pool"][number];

const goalInput = z.number().int().min(1).max(COMMUNITY_GOAL_MAX).nullable();

// `seen` in each of these is what the form showed when it was opened: a save is
// refused when that changed meanwhile (#6088). An older page leaves it out.

/** PUT /api/challenges/community/admin/week: null = back to the formula. */
export const communityWeekGoalInputSchema = staffReasonSchema.extend({
	goal: goalInput,
	/** False: the form did not say that this goal is met at once (#6086). */
	meetsNow: z.boolean().optional(),
	seen: z.object({ goal: z.number(), week: z.number().int() }).optional(),
});
export type CommunityWeekGoalInput = z.infer<
	typeof communityWeekGoalInputSchema
>;

/** PUT /api/challenges/community/admin/overtime: from the next week on. */
export const communityOvertimeInputSchema = staffReasonSchema.extend({
	seen: communityOvertimeStagesSchema.optional(),
	stages: communityOvertimeStagesSchema,
});
export type CommunityOvertimeInput = z.infer<
	typeof communityOvertimeInputSchema
>;

/** PUT /api/challenges/community/admin/pool/:id: null = by the formula. */
export const communityPoolGoalInputSchema = staffReasonSchema.extend({
	fixedGoal: goalInput,
	seen: z
		.object({
			fixedGoal: z.number().nullable(),
			sharePercent: z.number().nullable(),
		})
		.optional(),
	sharePercent: z.number().min(0.1).max(100).nullable(),
});
export type CommunityPoolGoalInput = z.infer<
	typeof communityPoolGoalInputSchema
>;

/** PUT /api/challenges/community/admin/pool/:id/bonus: null = no bonus. */
export const communityPoolBonusInputSchema = staffReasonSchema.extend({
	bonus: communityBonusSchema.nullable(),
	seen: z.object({ bonus: communityBonusSchema.nullable() }).optional(),
});
export type CommunityPoolBonusInput = z.infer<
	typeof communityPoolBonusInputSchema
>;

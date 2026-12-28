/**
 * Picked guild contracts (/api/guilds/:tag/contracts*): officers and the
 * owner pick the week's contracts from the staff contract pool and pin one;
 * members' runs fill the bar. Request schemas the server validates with,
 * response schemas for the OpenAPI document, and the DTO types the web
 * reads. Numbers live in ./guilds-rules (section 15).
 */
import { z } from "zod";

import { CONTRACT_CATEGORIES } from "./contract-time";
import { HubTaskSchema } from "./contracts-hub";
import { guildRivalResultSchema, guildTrophySchema } from "./guild-rivals";
import { guildWeekResultsSchema } from "./guild-week-scores";
import { guildPlayerSchema } from "./guilds";

const OBJECT_ID_RE = /^[a-f0-9]{24}$/iu;

/* ------------------------------ input schemas ----------------------------- */

export const pickGuildContractSchema = z.object({
	contractId: z.string().regex(OBJECT_ID_RE, "Pick a contract."),
});
export type PickGuildContractInput = z.infer<typeof pickGuildContractSchema>;

export const pinGuildContractSchema = z.object({
	/** true pins this contract (unpinning any other); false unpins it. */
	pinned: z.boolean(),
});
export type PinGuildContractInput = z.infer<typeof pinGuildContractSchema>;

/* ----------------------------- response schemas --------------------------- */

const medalEnum = z.enum(["bronze", "silver", "gold"]);

export const guildContractContributorSchema = z.object({
	/** Counted points (each member's part is capped at 20% of the goal). */
	amount: z.number().int(),
	player: guildPlayerSchema,
});
export type GuildContractContributor = z.infer<
	typeof guildContractContributorSchema
>;

/** One member's part of a picked contract in the running week. */
export const guildContractMemberSchema = z.object({
	/** Points that count, stopped at the cap. */
	counted: z.number().int(),
	/**
	 * When this member's runs start to count: 24 hours after they joined
	 * (NEW_MEMBER_WAIT_MS). Null once they count.
	 */
	countsFrom: z.string().nullable(),
	player: guildPlayerSchema,
	/** Points before the cap. */
	raw: z.number().int(),
});
export type GuildContractMember = z.infer<typeof guildContractMemberSchema>;

/**
 * What one run of a picked contract asks, with the viewer's own progress: on
 * the run they are on, else on their newest finished one of this pick.
 */
export const guildContractRunSchema = z.object({
	/** Score contracts: the run's score so far. */
	score: z.number().int().min(0),
	/** Score to reach (score contracts); 0 for task contracts. */
	scoreGoal: z.number().int().min(0),
	/** Null: the viewer has not taken it since the pick (progress is 0). */
	status: z.enum(["active", "complete", "rewarded"]).nullable(),
	/**
	 * How often the viewer took it this week, of GUILD_CONTRACT_TAKES_MAX; a run
	 * given up or out of time is not counted.
	 */
	taken: z.number().int().min(0).optional(),
	/** Display order. Score contracts: `goal` is the score one hit adds. */
	tasks: z.array(HubTaskSchema),
});
export type GuildContractRun = z.infer<typeof guildContractRunSchema>;

/** One picked contract and the guild's bar on it. */
export const guildPickedContractSchema = z.object({
	/** Side job or story job: which part of the contract board it is from. */
	category: z.enum(CONTRACT_CATEGORIES),
	/** Most one member can add (20% of the goal). */
	cap: z.number().int(),
	/** Bar reached the goal (100%, silver). */
	completed: z.boolean(),
	contractId: z.string(),
	/** Members whose runs added anything. */
	contributors: z.number().int(),
	description: z.string(),
	goal: z.number().int(),
	/** Highest medal reached; null below bronze. */
	medal: medalEnum.nullable(),
	/**
	 * Every member now in the guild with their part, most first. Only for the
	 * running week: last week's results keep the best contributors (`top`).
	 */
	members: z.array(guildContractMemberSchema).optional(),
	/**
	 * The viewer's own part: `counted` stops at the cap, `raw` does not. Null
	 * in last week's results, which keep the best contributors only.
	 * `countsFrom`: a new member's runs start to count then (absent: they do).
	 */
	mine: z
		.object({
			counted: z.number().int(),
			countsFrom: z.string().optional(),
			raw: z.number().int(),
		})
		.nullable(),
	/** What a member must add to count as a qualified contributor (2%). */
	minimum: z.number().int(),
	name: z.string(),
	pickedAt: z.string(),
	/** Null when the officer's account is gone. */
	pickedBy: guildPlayerSchema.nullable(),
	pinned: z.boolean(),
	/** Sum of every member's counted part. */
	progress: z.number().int(),
	/** Members at or over the minimum. */
	qualified: z.number().int(),
	/** The tasks with the viewer's progress. Only for the running week. */
	run: guildContractRunSchema.optional(),
	/** What one run asks: the task texts, display order. */
	tasks: z.array(z.string()),
	/** Best contributors, counted amounts, highest first. */
	top: z.array(guildContractContributorSchema),
});
export type GuildPickedContract = z.infer<typeof guildPickedContractSchema>;

/** GET /api/guilds/:tag/contracts: this week's picks (members only). */
export const guildContractWeekSchema = z.object({
	/** The viewer may pick and pin (officer or owner). */
	canManage: z.boolean(),
	contracts: z.array(guildPickedContractSchema),
	/** Picks one week allows. */
	picksMax: z.number().int(),
	weekEnd: z.string(),
	weekStart: z.string(),
});
export type GuildContractWeek = z.infer<typeof guildContractWeekSchema>;

/** A contract of the pool officers pick from. */
export const guildPoolContractSchema = z.object({
	category: z.enum(CONTRACT_CATEGORIES),
	contractId: z.string(),
	description: z.string(),
	name: z.string(),
	/** Score to reach (score contracts); 0 for task contracts. */
	scoreGoal: z.number().int(),
	/** Task texts, display order. */
	tasks: z.array(z.string()),
});
export type GuildPoolContract = z.infer<typeof guildPoolContractSchema>;

/** GET /api/guilds/:tag/contracts/pool (officer or owner). */
export const guildContractPoolSchema = z.object({
	items: z.array(guildPoolContractSchema),
	/** Picks still open this week (0: the week is full). */
	picksLeft: z.number().int(),
});
export type GuildContractPool = z.infer<typeof guildContractPoolSchema>;

/** GET /api/guilds/:tag/contracts/last-week: the closed week (members only). */
export const guildContractLastWeekSchema = z.object({
	/** Final bars, frozen when the week closed; empty when nothing was picked. */
	contracts: z.array(guildPickedContractSchema),
	/** How the week's rivalry ended; null when the guild had no rival. */
	rival: guildRivalResultSchema.nullable(),
	/** The guild's place, score, the week before and the best member. */
	scores: guildWeekResultsSchema,
	/** Trophies won that week (looks only). */
	trophies: z.array(guildTrophySchema),
	weekEnd: z.string(),
	weekStart: z.string(),
});
export type GuildContractLastWeek = z.infer<typeof guildContractLastWeekSchema>;

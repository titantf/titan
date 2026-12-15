/**
 * Picked guild contracts (/api/guilds/:tag/contracts*): officers and the
 * owner pick the week's contracts from the staff contract pool and pin one;
 * members' runs fill the bar. Request schemas the server validates with,
 * response schemas for the OpenAPI document, and the DTO types the web
 * reads. Numbers live in ./guilds-rules (section 15).
 */
import { z } from "zod";

import { CONTRACT_CATEGORIES } from "./contract-time";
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

/** One picked contract and the guild's bar on it. */
export const guildPickedContractSchema = z.object({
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
	weekEnd: z.string(),
	weekStart: z.string(),
});
export type GuildContractLastWeek = z.infer<typeof guildContractLastWeekSchema>;

/**
 * Player contracts: request and response schemas of `/api/player-contracts`
 * (board, detail, mine, designer options, create, cancel, staff queue and
 * actions). The limits live zod free in ./player-contract-rules.
 */
import { z } from "zod";
import type { PlayerContractLawCode } from "./player-contract-rules";
import {
	PLAYER_CONTRACT_LIMITS as L,
	PLAYER_CONTRACT_CLASSES,
	PLAYER_CONTRACT_LAW_CODES,
	PLAYER_CONTRACT_QUEUES,
	PLAYER_CONTRACT_SORTS,
	PLAYER_CONTRACT_STATUSES,
	PLAYER_CONTRACT_TEAMS,
} from "./player-contract-rules";

export * from "./player-contract-rules";

const objectIdString = z.string().regex(/^[a-f\d]{24}$/iu, "Invalid id");

/* --------------------------------- inputs ---------------------------------- */

const lawCodeSchema = z.enum(
	PLAYER_CONTRACT_LAW_CODES as [
		PlayerContractLawCode,
		...PlayerContractLawCode[],
	]
);

const nameList = (max: number) =>
	z.array(z.string().trim().min(1).max(64)).max(max).default([]);

/** One task as the designer sends it: a law module, a goal and structured filters. */
export const playerContractTaskInputSchema = z.object({
	classes: z.array(z.enum(PLAYER_CONTRACT_CLASSES)).max(9).default([]),
	code: lawCodeSchema,
	gamemodes: nameList(L.filterMaxGamemodes),
	goal: z.number().int().min(1),
	maps: nameList(L.filterMaxMaps),
	teams: z.array(z.enum(PLAYER_CONTRACT_TEAMS)).max(2).default([]),
});
export type PlayerContractTaskInput = z.infer<
	typeof playerContractTaskInputSchema
>;

/** POST /api/player-contracts. Money in cents; the reward is whole dollars. */
export const playerContractCreateSchema = z.object({
	description: z
		.string()
		.max(L.descriptionMax * 2)
		.default(""),
	durationDays: z.number().int().min(L.durationMinDays).max(L.durationMaxDays),
	name: z.string().max(L.nameMax * 2),
	rewardCents: z
		.number()
		.int()
		.min(L.rewardMinCents)
		.max(L.rewardMaxCents)
		.multipleOf(100, "The reward is whole dollars"),
	runLimitHours: z
		.number()
		.int()
		.min(L.runLimitMinHours)
		.max(L.runLimitMaxHours),
	slots: z.number().int().min(L.slotsMin).max(L.slotsMax),
	tasks: z.array(playerContractTaskInputSchema).min(L.tasksMin).max(L.tasksMax),
});
export type PlayerContractCreateInput = z.infer<
	typeof playerContractCreateSchema
>;

export const playerContractBoardQuerySchema = z.object({
	class: z.enum(PLAYER_CONTRACT_CLASSES).optional(),
	code: lawCodeSchema.optional(),
	limit: z.coerce.number().int().min(1).max(50).default(24),
	minRewardCents: z.coerce
		.number()
		.int()
		.min(0)
		.max(L.rewardMaxCents)
		.optional(),
	page: z.coerce.number().int().min(1).max(1000).default(1),
	sort: z.enum(PLAYER_CONTRACT_SORTS).default("newest"),
});
export type PlayerContractBoardQuery = z.infer<
	typeof playerContractBoardQuerySchema
>;

export const playerContractQueueQuerySchema = z.object({
	page: z.coerce.number().int().min(1).max(1000).default(1),
	tab: z.enum(PLAYER_CONTRACT_QUEUES).default("pending"),
});

export const playerContractIdParamSchema = z.object({ id: objectIdString });

/* -------------------------------- responses -------------------------------- */

export const playerContractTaskSchema = z.object({
	classes: z.array(z.enum(PLAYER_CONTRACT_CLASSES)),
	code: z.string(),
	gamemodes: z.array(z.string()),
	goal: z.number().int(),
	label: z.string(),
	maps: z.array(z.string()),
	name: z.string(),
	teams: z.array(z.enum(PLAYER_CONTRACT_TEAMS)),
});
export type PlayerContractTask = z.infer<typeof playerContractTaskSchema>;

export const playerContractAuthorSchema = z.object({
	avatar: z.string(),
	name: z.string(),
	steamId: z.string(),
});

export const playerContractSummarySchema = z.object({
	author: playerContractAuthorSchema,
	completions: z.number().int(),
	createdAt: z.string(),
	description: z.string(),
	endsAt: z.string().nullable(),
	id: z.string(),
	name: z.string(),
	rewardCents: z.number().int(),
	runLimitHours: z.number().int(),
	slots: z.number().int(),
	slotsLeft: z.number().int(),
	status: z.enum(PLAYER_CONTRACT_STATUSES),
	tasks: z.array(playerContractTaskSchema),
});
export type PlayerContractSummary = z.infer<typeof playerContractSummarySchema>;

export const playerContractBoardSchema = z.object({
	items: z.array(playerContractSummarySchema),
	page: z.number().int(),
	pages: z.number().int(),
	total: z.number().int(),
});
export type PlayerContractBoard = z.infer<typeof playerContractBoardSchema>;

/** Why the viewer can or cannot take the job in game (null when signed out). */
export const playerContractEligibilitySchema = z.object({
	ok: z.boolean(),
	reasons: z.array(z.string()),
});
export type PlayerContractEligibility = z.infer<
	typeof playerContractEligibilitySchema
>;

/** Money of a contract: shown to its author and to staff only. */
export const playerContractLedgerSchema = z.object({
	escrowCents: z.number().int(),
	feeCents: z.number().int(),
	paidCents: z.number().int(),
	poolCents: z.number().int(),
	refundedCents: z.number().int(),
});
export type PlayerContractLedger = z.infer<typeof playerContractLedgerSchema>;

export const playerContractCompletionSchema = z.object({
	cents: z.number().int(),
	name: z.string(),
	paidAt: z.string(),
	steamId: z.string(),
});

export const playerContractDetailSchema = playerContractSummarySchema.extend({
	activeRuns: z.number().int(),
	canCancel: z.boolean(),
	completionsList: z.array(playerContractCompletionSchema),
	eligibility: playerContractEligibilitySchema.nullable(),
	isAuthor: z.boolean(),
	ledger: playerContractLedgerSchema.nullable(),
	review: z
		.object({
			reason: z.string(),
			reviewedAt: z.string().nullable(),
		})
		.nullable(),
});
export type PlayerContractDetail = z.infer<typeof playerContractDetailSchema>;

export const playerContractMineSchema = z.object({
	author: z.object({
		eligibility: playerContractEligibilitySchema,
		openCount: z.number().int(),
		trusted: z.boolean(),
	}),
	items: z.array(
		playerContractSummarySchema.extend({ ledger: playerContractLedgerSchema })
	),
	stats: z.object({
		completions: z.number().int(),
		feesCents: z.number().int(),
		fundedCents: z.number().int(),
		paidCents: z.number().int(),
		refundedCents: z.number().int(),
	}),
});
export type PlayerContractMine = z.infer<typeof playerContractMineSchema>;

export const playerContractOptionsSchema = z.object({
	balanceCents: z.number().int().nullable(),
	classes: z.array(z.enum(PLAYER_CONTRACT_CLASSES)),
	eligibility: playerContractEligibilitySchema.nullable(),
	gamemodes: z.array(z.string()),
	maps: z.array(z.string()),
	modules: z.array(
		z.object({
			class: z.enum(["count", "amount"]),
			code: z.string(),
			description: z.string(),
			label: z.string(),
		})
	),
	teams: z.array(z.enum(PLAYER_CONTRACT_TEAMS)),
	todayFundedCents: z.number().int(),
	trusted: z.boolean(),
});
export type PlayerContractOptions = z.infer<typeof playerContractOptionsSchema>;

export const playerContractCreateResultSchema = z.object({
	balanceCents: z.number().int(),
	contract: playerContractSummarySchema,
});
export type PlayerContractCreateResult = z.infer<
	typeof playerContractCreateResultSchema
>;

export const playerContractActionResultSchema = z.object({
	contract: playerContractSummarySchema,
	refundedCents: z.number().int(),
});
export type PlayerContractActionResult = z.infer<
	typeof playerContractActionResultSchema
>;

export const playerContractQueueItemSchema = playerContractSummarySchema.extend(
	{
		ledger: playerContractLedgerSchema,
		reports: z.number().int(),
		review: z
			.object({
				reason: z.string(),
				reviewedAt: z.string().nullable(),
				reviewer: z.string(),
			})
			.nullable(),
	}
);
export type PlayerContractQueueItem = z.infer<
	typeof playerContractQueueItemSchema
>;

export const playerContractQueueSchema = z.object({
	counts: z.record(z.enum(PLAYER_CONTRACT_QUEUES), z.number().int()),
	items: z.array(playerContractQueueItemSchema),
	page: z.number().int(),
	pages: z.number().int(),
});
export type PlayerContractQueuePage = z.infer<typeof playerContractQueueSchema>;

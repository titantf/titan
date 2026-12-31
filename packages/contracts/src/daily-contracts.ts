/**
 * Daily contracts in the staff editor (#1699, `/api/progression/admin/quests`):
 * what staff send, the contract as they edit it and its card as players get
 * it. The objective is a task of the contract designer
 * (`./player-contracts`), so it can only be something the game counts.
 */
import { z } from "zod";

import { HubRewardSchema, LawRuleSchema } from "./contracts-hub";
import {
	DAILY_CONTRACT_LIMITS as D,
	DAILY_FREQUENCIES,
	DAILY_RARITIES,
	DAILY_SCOPES,
} from "./daily-contract-rules";
import { isoDateTimeSchema } from "./dates";
import { editVersionSchema } from "./edit-version";
import { playerContractTaskInputSchema } from "./player-contracts";

const amount = (max: number) => z.number().int().min(0).max(max);

/** What to do and where; the goal is a field of the contract. */
export const dailyTaskSchema = playerContractTaskInputSchema.omit({
	after: true,
	goal: true,
	pace: true,
	servers: true,
});
export type DailyTask = z.infer<typeof dailyTaskSchema>;

/** A reward of its own. Battle pass XP goes to players with an open pass. */
export const dailyPaySchema = z.object({
	battlepassXp: amount(D.battlepassXpMax),
	gems: amount(D.gemsMax),
	xp: amount(D.xpMax),
});
export type DailyPay = z.infer<typeof dailyPaySchema>;

export const dailyContractInputSchema = z
	.object({
		/** Empty: the words of the objective. */
		description: z.string().trim().max(D.descriptionMax),
		enabled: z.boolean(),
		/** Drops until then. Null: no end. */
		endsAt: isoDateTimeSchema.nullable(),
		frequency: z.enum(DAILY_FREQUENCIES),
		goal: z.number().int().min(1).max(D.goalMax),
		/** Counts only without a `rarity`. */
		hard: z.boolean(),
		/** Null: the usual reward of its difficulty. */
		pay: dailyPaySchema
			.refine((pay) => pay.xp + pay.gems > 0, "Give XP or gems")
			.nullable(),
		/** Only for Titan+ members (#370); it pays more than `pay` says. */
		plusOnly: z.boolean().default(false),
		/** Null: none (#193). It drops less often and pays more than `pay` says. */
		rarity: z.enum(DAILY_RARITIES).nullable().default(null),
		/** The contract this one is a copy of, or the one being edited. */
		ruleFrom: z
			.string()
			.regex(/^[a-f\d]{24}$/i, "Invalid id")
			.optional(),
		/** Who fills it (#196). One of a group is open to all, so never Titan+. */
		scope: z.enum(DAILY_SCOPES).default("player"),
		/** Drops from then. Null: at once. */
		startsAt: isoDateTimeSchema.nullable(),
		/** Null: keep the objective of the edited (or copied) contract. */
		task: dailyTaskSchema.nullable(),
		/** Hours to finish it, from when a player gets it (#349). Null: no limit. */
		timeLimitHours: z
			.number()
			.int()
			.min(1)
			.max(D.timeLimitHoursMax)
			.nullable()
			.default(null),
		/** Of the contract being edited; a new one and a copy have none. */
		version: editVersionSchema,
	})
	.refine(
		({ endsAt, startsAt }) => !(startsAt && endsAt) || endsAt > startsAt,
		{ message: "The end must be after the start", path: ["endsAt"] }
	)
	.refine(({ plusOnly, scope }) => scope === "player" || !plusOnly, {
		message: "A group contract is for everyone, not only for Titan+ members",
		path: ["plusOnly"],
	})
	.refine(({ rarity, scope }) => scope === "player" || rarity === null, {
		message: "A group contract does not drop, so it has no rarity",
		path: ["rarity"],
	});
export type DailyContractInput = z.output<typeof dailyContractInputSchema>;
/** The same as the website sends it: dates as ISO text. */
export type DailyContractBody = z.input<typeof dailyContractInputSchema>;

/** A contract as the editor opens it. */
export const dailyContractForEditSchema = z.object({
	description: z.string(),
	enabled: z.boolean(),
	endsAt: z.string().nullable(),
	frequency: z.enum(DAILY_FREQUENCIES),
	goal: z.number().int(),
	hard: z.boolean(),
	/** Players who hold it now and keep it as it is. */
	holders: z.number().int(),
	id: z.string(),
	pay: dailyPaySchema.nullable(),
	plusOnly: z.boolean(),
	rarity: z.enum(DAILY_RARITIES).nullable(),
	scope: z.enum(DAILY_SCOPES),
	startsAt: z.string().nullable(),
	/** Null: its objective cannot be shown with the pickers of the editor. */
	task: dailyTaskSchema.nullable(),
	timeLimitHours: z.number().int().nullable(),
	/** A save sends it back; refused when somebody changed it since (#6061). */
	version: z.string().nullable(),
});
export type DailyContractForEdit = z.infer<typeof dailyContractForEditSchema>;

/** The card of a contract, before it is saved. */
export const dailyContractPreviewSchema = z.object({
	description: z.string(),
	goal: z.number().int(),
	hard: z.boolean(),
	rarity: z.enum(DAILY_RARITIES).nullable(),
	/** Without an open battle pass. */
	rewards: z.array(HubRewardSchema),
	/** With an open battle pass. */
	rewardsWithPass: z.array(HubRewardSchema),
	rule: LawRuleSchema,
});
export type DailyContractPreview = z.infer<typeof dailyContractPreviewSchema>;

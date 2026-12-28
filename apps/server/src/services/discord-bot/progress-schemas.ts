// Wire shapes of the bot API's progress routes, /contracts and /challenge
// (routes/discord-game.ts). The data files next to this one are typed from
// them.
import { ContractKindSchema } from "@hype/contracts/contracts-hub";
import { z } from "zod";

/* ------------------------------- /contracts ------------------------------- */

export const contractRowSchema = z.object({
	/** When the time runs out. Null: no time limit (quests, packs). */
	deadline: z.iso.datetime().nullable(),
	/** What a full bar is: points to reach, summed over the tasks. */
	goal: z.number().int().min(0),
	kind: ContractKindSchema,
	name: z.string(),
	progress: z.number().int().min(0),
	/** complete: every task done, the reward waits on the website. */
	status: z.enum(["active", "complete"]),
});
export type ContractRow = z.infer<typeof contractRowSchema>;

export const contractsViewSchema = z.discriminatedUnion("status", [
	z.object({
		/** The asker's running contracts, quests and packs, at most 10. */
		contracts: z.array(contractRowSchema),
		/** Running contracts, quests and packs in all, also past the 10. */
		held: z.number().int().min(0),
		/** When the job board restocks next. */
		nextRestockAt: z.iso.datetime(),
		/** A private profile: the bot answers the asker only. */
		private: z.boolean(),
		quests: z.object({
			active: z.number().int().min(0),
			max: z.number().int().min(0),
		}),
		/** Side contracts started today (UTC), and the daily cap. */
		side: z.object({
			perDay: z.number().int().min(0),
			today: z.number().int().min(0),
		}),
		status: z.literal("ok"),
	}),
	/** The Discord account is not linked to a website account. */
	z.object({ status: z.literal("not_linked") }),
]);
export type ContractsView = z.infer<typeof contractsViewSchema>;

/* ------------------------------- /challenge ------------------------------- */

export const challengeViewSchema = z.object({
	/** The top contributors of the week, at most 5. */
	top: z.array(
		z.object({
			name: z.string(),
			points: z.number(),
			rank: z.number().int(),
		})
	),
	/** The community challenge running now. Null: none this week. */
	week: z
		.object({
			completedAt: z.iso.datetime().nullable(),
			endsAt: z.iso.datetime(),
			goal: z.number(),
			name: z.string(),
			number: z.number().int(),
			/** The goal is met and the week goes on (#1970). Null: not yet. */
			overtime: z
				.object({
					/** Points of the next stage, or of the last once all are done. */
					goal: z.number(),
					points: z.number(),
					/** The stage everyone plays for now. Null: all are done. */
					stage: z.number().int().nullable(),
					stages: z.number().int(),
				})
				.nullable(),
			participants: z.number().int(),
			progress: z.number(),
			status: z.enum(["active", "completed"]),
		})
		.nullable(),
	/** The asker's part of the week. Null: no linked account, or no week. */
	you: z
		.object({
			points: z.number().int(),
			/** A private profile: the bot answers the asker only. */
			private: z.boolean(),
			/** Null: no points yet. */
			rank: z.number().int().nullable(),
		})
		.nullable(),
});
export type ChallengeView = z.infer<typeof challengeViewSchema>;

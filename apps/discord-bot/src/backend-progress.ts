// The progress part of the bot's backend API (/api/discord/bot/contracts and
// /challenge): the shapes /contracts and /challenge show, and the calls for
// them (backend-game.ts adds them to the game backend).
import { z } from "zod";

import type { Call } from "./backend-game";

/* -------------------------------- contracts ------------------------------- */

const contractsSchema = z.discriminatedUnion("status", [
	z.object({
		contracts: z
			.array(
				z.object({
					/** Null: no time limit. */
					deadline: z.string().nullable(),
					goal: z.number(),
					/** job, side, class, quest or challenge (a challenge pack). */
					kind: z.string(),
					name: z.string(),
					progress: z.number(),
					/** complete: done, the reward waits on the website. */
					status: z.enum(["active", "complete"]),
				})
			)
			.max(10),
		/** Running in all, also the ones past the list. */
		held: z.number(),
		nextRestockAt: z.string(),
		private: z.boolean(),
		quests: z.object({ active: z.number(), max: z.number() }),
		side: z.object({ perDay: z.number(), today: z.number() }),
		status: z.literal("ok"),
	}),
	z.object({ status: z.literal("not_linked") }),
]);
export type ContractsView = z.infer<typeof contractsSchema>;

/* -------------------------------- challenge ------------------------------- */

const challengeSchema = z.object({
	top: z
		.array(z.object({ name: z.string(), points: z.number(), rank: z.number() }))
		.max(10),
	/** Null: no community challenge runs. */
	week: z
		.object({
			completedAt: z.string().nullable(),
			endsAt: z.string(),
			goal: z.number(),
			name: z.string(),
			number: z.number(),
			/** Set once the goal is met and the week goes on; an older backend
			 * does not send it. */
			overtime: z
				.object({
					/** Points of the next stage, or of the last once all are done. */
					goal: z.number(),
					points: z.number(),
					/** The stage everyone plays for now. Null: all are done. */
					stage: z.number().nullable(),
					stages: z.number(),
				})
				.nullish(),
			participants: z.number(),
			progress: z.number(),
			status: z.enum(["active", "completed"]),
		})
		.nullable(),
	/** Null: the asker has no linked account. */
	you: z
		.object({
			points: z.number(),
			private: z.boolean(),
			/** Null: no points yet. */
			rank: z.number().nullable(),
		})
		.nullable(),
});
export type ChallengeView = z.infer<typeof challengeSchema>;

/* ---------------------------------- calls --------------------------------- */

export interface ProgressBackend {
	/** This week's community challenge and the asker's part in it. */
	challenge: (discordId: string | null) => Promise<ChallengeView>;
	/** The asker's running contracts, quests and challenge packs. */
	contracts: (discordId: string) => Promise<ContractsView>;
}

export const progressBackend = (call: Call): ProgressBackend => ({
	challenge: (discordId) =>
		call(
			"GET",
			"/challenge",
			challengeSchema,
			discordId === null ? {} : { discordId }
		),
	contracts: (discordId) =>
		call("GET", "/contracts", contractsSchema, { discordId }),
});

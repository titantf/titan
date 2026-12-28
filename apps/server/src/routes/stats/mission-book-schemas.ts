// Response schema of the MvM Book (#4074). It documents the wire shapes of
// @hype/contracts/mission-book for OpenAPI.
import { MISSION_TIERS } from "@hype/contracts/staff-map-pools";
import { z } from "zod";

import { exactTime } from "./mission-schemas";

/** The board of a time. */
export const bookMode = {
	extended: z.boolean().describe("With the extended upgrades"),
	x1000: z.boolean().describe("At x1000 credits"),
};

const count = (what: string) =>
	z.object({ done: z.number(), of: z.number() }).describe(what);

/** What a player has on a mission. */
export const bookMine = z.object({
	best: z
		.object({
			...bookMode,
			exact: exactTime,
			seconds: z.number(),
			teamSize: z.number().optional(),
		})
		.optional()
		.describe("Their fastest ranked run; absent without one"),
	finished: z
		.boolean()
		.describe("false: played, and no finished run of theirs counts"),
	next: z
		.object({
			at: z
				.object({
					...bookMode,
					gap: z.number().describe("Seconds to win on their best time there"),
					seconds: z.number().describe("The slowest time that gets it"),
					teamSize: z.number(),
				})
				.optional()
				.describe("Where they are closest to it; absent without star times"),
			stars: z.number(),
		})
		.optional()
		.describe("The next star; absent with 5 stars or no finished run"),
	paid: z
		.array(z.number())
		.describe("The star counts (2 to 5) whose chest they got"),
	payable: z
		.number()
		.describe("The most stars of a run they played enough waves of"),
	stars: z.number().describe("The most stars of a ranked run, 0 without any"),
});

export const bookExtra = z
	.enum(["other", "short", "unused"])
	.optional()
	.describe(
		"Why it is not part of the 100%: not on our lists, too short for rewards, or no server plays it; absent for one that is"
	);

export const bookChest = z
	.object({
		earned: z.boolean(),
		left: z
			.number()
			.describe("Missions whose chest for 5 stars is not theirs yet"),
	})
	.nullable()
	.describe("The chest for 5 stars on every mission; null without one");

export const bookTotals = z.object({
	fiveStars: count("Missions with 5 stars"),
	mapChests: count("Chests for 5 stars on every mission of a map"),
	missions: count("Finished missions"),
	starChests: count("Chests for 2, 3, 4 and 5 stars on a mission"),
});

/** Whose book it is, and all of it added up. */
export const bookSummary = {
	extraFinished: z
		.number()
		.describe("Finished missions that are not part of the 100%"),
	owner: z.object({
		avatar: z.string(),
		isOwner: z.boolean(),
		name: z.string(),
		steamId: z.string(),
	}),
	totals: bookTotals,
};

export const missionBookResponse = z.object({
	...bookSummary,
	maps: z.array(
		z.object({
			chest: bookChest,
			map: z.string(),
			missions: z.array(
				z.object({
					extra: bookExtra,
					id: z.string().describe("The mission's popfile name, lower case"),
					mine: bookMine
						.optional()
						.describe("Absent when they never played it"),
					name: z.string(),
					tier: z.enum(MISSION_TIERS),
					waves: z.number().nullable().describe("null when it is not known"),
				})
			),
		})
	),
});

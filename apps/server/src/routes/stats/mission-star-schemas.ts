// Request and response schemas of the stars of the MvM records (#1893), for
// the site (./mission-times.ts) and the game servers
// (../game/domains/presentation-gamemodes.ts). They document
// @hype/contracts/mission-stars for OpenAPI.
import { z } from "zod";

import { missionBestStars, missionFile } from "./mission-schemas";

/** Which mission, at which difficulty and team size. */
export const missionStarsQuery = z.object({
	extended: z
		.enum(["0", "1"])
		.optional()
		.describe("1: with the extended upgrades"),
	mission: missionFile.describe(
		"The mission's popfile name; the map's name for a map's own mission"
	),
	team: z.coerce
		.number()
		.int()
		.min(1)
		.max(100)
		.optional()
		.describe("Players of the team (1: solo); without it every team size"),
	x1000: z
		.enum(["0", "1"])
		.optional()
		.describe(
			"1: x1000; 0: normal difficulty. Without both choices the one the mission's board opens with"
		),
});

const starTimes = z
	.array(z.number())
	.length(4)
	.describe("The slowest seconds for 5, 4, 3 and 2 stars; slower is 1 star");

export const missionStarsResponse = z.object({
	extended: z.boolean(),
	groups: z
		.array(z.object({ extended: z.boolean(), x1000: z.boolean() }))
		.describe("Every difficulty of the mission with star times"),
	map: z.string(),
	mission: z.string().describe("The mission's popfile name, lower case"),
	teams: z
		.array(
			z.object({
				clears: z.number().describe("Ranked clears that count for the times"),
				estimated: z
					.boolean()
					.describe("The times do not come from real clears alone yet"),
				teamSize: z.number(),
				times: starTimes,
				waves: z
					.array(z.array(z.number()).max(4))
					.describe(
						"Of each wave, in order, an empty list for a wave without star times; empty when nothing is known of the waves"
					),
			})
		)
		.describe("Smallest team first; empty while there are no star times"),
	x1000: z.boolean(),
});

export const myMissionStarsResponse = z.object({
	items: z.array(
		z.object({
			id: z.string().describe("The mission's popfile name, lower case"),
			paid: z
				.array(z.number())
				.describe("The star counts (2 to 5) you got a chest for"),
			stars: missionBestStars.describe(
				"Your most stars, per difficulty; one without stars is absent"
			),
		})
	),
});

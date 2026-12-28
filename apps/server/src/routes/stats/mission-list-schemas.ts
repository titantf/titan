// Request and response schemas of the list of MvM missions (#4160), with and
// without a player. They document the wire shapes of @hype/contracts/mission-list.
import {
	MISSION_LIST_GROUPS,
	MISSION_LIST_RECORDS,
	MISSION_LIST_SORTS,
	MISSION_OWN_SORTS,
	MISSION_STATES,
} from "@hype/contracts/mission-list";
import { MISSION_TIERS } from "@hype/contracts/staff-map-pools";
import { z } from "zod";

import {
	bookChest,
	bookExtra,
	bookMine,
	bookMode,
	bookSummary,
	bookTotals,
} from "./mission-book-schemas";
import { MODES } from "./mission-run-schemas";
import { exactTime, missionFile } from "./mission-schemas";

/** The choices of the list that everybody sees. */
export const missionListQuery = z.object({
	group: z
		.enum(MISSION_LIST_GROUPS)
		.optional()
		.describe("map (the default): under their map; none: one list"),
	live: z
		.enum(["0", "1"])
		.optional()
		.describe("1: only what a server with a free place has on now"),
	map: missionFile.optional().describe("Map name"),
	mode: z
		.enum(MODES)
		.optional()
		.describe(
			"Missions with a ranked time in this mode; the records are the ones there"
		),
	page: z.coerce.number().int().min(1).max(1000).optional(),
	q: z
		.string()
		.trim()
		.max(100)
		.optional()
		.describe("Words that are all in the names of the mission and its map"),
	records: z
		.enum(MISSION_LIST_RECORDS)
		.optional()
		.describe("Missions with a ranked time, or without one yet"),
	sort: z
		.enum(MISSION_LIST_SORTS)
		.optional()
		.describe(
			"runs (the default): the most first; newest: the newest record; time: the fastest record; waves: the fewest; tier: the easiest; name"
		),
	tier: z
		.enum(MISSION_TIERS)
		.optional()
		.describe("Difficulty; `other`: nobody knows it"),
	waves: z.coerce
		.number()
		.int()
		.min(1)
		.max(1000)
		.optional()
		.describe("Missions with this many waves"),
});

/** The same with a player: what is left for them, and their own orders. */
export const playerMissionListQuery = missionListQuery.extend({
	sort: z
		.enum([...MISSION_LIST_SORTS, ...MISSION_OWN_SORTS])
		.optional()
		.describe(
			"As for everybody, and next: the closest to one star more; stars: their most first; rank: their best place first"
		),
	yours: z
		.enum(MISSION_STATES)
		.optional()
		.describe(
			"unfinished; stars: not 5 yet; chests: a star chest is missing; complete: 5 stars and every chest"
		),
});

const facet = z.array(z.object({ count: z.number(), value: z.string() }));

export const missionListResponse = z.object({
	facets: z
		.object({
			live: facet,
			map: facet,
			mode: facet,
			records: facet,
			tier: facet,
			waves: facet,
			yours: facet.describe("Empty without a player"),
		})
		.describe(
			"How many missions each choice would show, with the other choices as they are"
		),
	items: z.array(
		z.object({
			extra: bookExtra,
			id: z.string().describe("The mission's popfile name, lower case"),
			map: z.string(),
			mine: bookMine
				.extend({
					rank: z
						.number()
						.optional()
						.describe(
							"The place of their team on the board of `best`, 1 for the record"
						),
				})
				.optional()
				.describe("Absent without a player, and when they never played it"),
			name: z.string(),
			record: z
				.object({
					...bookMode,
					at: z.string().describe("ISO time it was finished"),
					exact: exactTime,
					seconds: z.number(),
					stars: z
						.number()
						.optional()
						.describe("The most stars of a run in the same mode"),
				})
				.optional()
				.describe("The fastest ranked run; absent when nobody has one"),
			runs: z.number().describe("Ranked runs, of the picked mode only"),
			tier: z.enum(MISSION_TIERS),
			waves: z.number().nullable().describe("null when it is not known"),
		})
	),
	maps: z
		.array(
			z.object({
				chest: bookChest,
				map: z.string(),
				totals: bookTotals
					.optional()
					.describe("What the player has of the map; absent without one"),
			})
		)
		.describe("The maps of `items` in their order; empty with `group=none`"),
	own: z
		.object(bookSummary)
		.nullable()
		.describe("The player and all of their book; null without one"),
	page: z.number(),
	pages: z.number(),
	total: z.number().describe("Missions that fit"),
});

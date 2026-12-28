// Request and response schemas of the finished MvM runs (./mission-times.ts,
// #1893). They document the wire shapes of @hype/contracts/mission-runs.
import {
	MISSION_CLASSES,
	MISSION_RUN_MODES,
	MISSION_RUN_SORTS,
	MISSION_RUN_STAT_KEYS,
	MISSION_RUN_STATUSES,
	MISSION_UNRANKED_REASONS,
	type MissionRunMode,
	type MissionRunStat,
	type MissionUnrankedReason,
} from "@hype/contracts/mission-runs";
import { MISSION_TIERS } from "@hype/contracts/staff-map-pools";
import { z } from "zod";

import { objectId } from "../../lib/http";
import {
	exactTime,
	missionFile,
	missionInvalid,
	missionPlayedOn,
	missionPlayer,
} from "./mission-schemas";

/** The keys of an object of words, for `z.enum`. */
const keysOf = <T extends string>(words: Record<T, string>) =>
	Object.keys(words) as [T, ...T[]];

const STEAMID64_RE = /^\d{17}$/;

export const MODES = keysOf<MissionRunMode>(MISSION_RUN_MODES);

/** The choices of the runs. */
export const missionRunsQuery = z.object({
	best: z
		.enum(["0", "1"])
		.optional()
		.describe(
			"1, with `player`: only their fastest ranked run of each mission and mode"
		),
	class: z
		.enum(MISSION_CLASSES)
		.optional()
		.describe("Runs with a player of this class"),
	invalid: z
		.enum(["0", "1"])
		.optional()
		.describe("1: the runs that do not count too"),
	map: missionFile.optional().describe("Map name"),
	mission: missionFile
		.optional()
		.describe("The popfile name of a mission: only its runs"),
	mode: z
		.enum(MODES)
		.optional()
		.describe("x1000 or not, with the extended upgrades or not"),
	page: z.coerce.number().int().min(1).max(1000).optional(),
	player: z
		.string()
		.regex(STEAMID64_RE, "Invalid SteamID64")
		.optional()
		.describe("The SteamID64 of a player: only the runs they finished"),
	q: z
		.string()
		.trim()
		.max(100)
		.optional()
		.describe(
			"The start of a player's name, a SteamID64, or words that are all in the names of a mission and its map"
		),
	server: objectId.optional().describe("A server's id, as in `servers`"),
	sort: z
		.enum(MISSION_RUN_SORTS)
		.optional()
		.describe(
			"newest (the default), stars: the most first, or fastest, which needs `mission`"
		),
	team: z.coerce
		.number()
		.int()
		.min(1)
		.max(10)
		.optional()
		.describe("Players at the finish"),
	tier: z
		.enum(MISSION_TIERS)
		.optional()
		.describe(
			"Difficulty of the mission, as its file says it when it is on none of our lists; `other`: nobody knows it"
		),
});

const runServer = z
	.object({
		id: z
			.string()
			.nullable()
			.describe("Of its page /servers/{id}; null when it has none any more"),
		name: z.string(),
	})
	.optional()
	.describe("Absent when nobody knows it: older runs were saved without");

const runFields = {
	...missionPlayedOn,
	completedAt: z.string().describe("ISO time the mission was finished"),
	creditGrade: z
		.string()
		.optional()
		.describe("Absent when the run was saved without one"),
	exact: exactTime,
	id: z.string().describe("The run's own id"),
	invalid: missionInvalid.optional(),
	mission: z.object({
		id: z.string().describe("The mission's popfile name, lower case"),
		map: z.string(),
		name: z.string(),
		tier: z.enum(MISSION_TIERS),
	}),
	mode: z.enum(MODES),
	seconds: z
		.number()
		.nullable()
		.describe(
			"The won waves added up: no breaks, no lost tries. An `older` run has the whole time from start to end; null when no time was saved"
		),
	server: runServer,
	stars: z
		.number()
		.optional()
		.describe("Absent when the run was saved without them"),
	status: z
		.enum(MISSION_RUN_STATUSES)
		.describe(
			"`unranked` and `invalid` runs say why; `older`: from before the ranked rules"
		),
	teamSize: z.number(),
	unranked: z
		.enum(keysOf<MissionUnrankedReason>(MISSION_UNRANKED_REASONS))
		.optional()
		.describe("Why the run has no rank"),
	waves: z.number().optional().describe("Waves the mission has"),
};

const PLACE =
	"Its place on the board of its mission and mode, 1 for the record; only the best ranked run of a team has one";
const boardPlace = z.number().optional();

export const missionRunListResponse = z.object({
	items: z.array(
		z.object({
			...runFields,
			personalBest: z
				.literal(true)
				.optional()
				.describe(
					"With `player`: their fastest ranked run of its mission and mode"
				),
			players: z.array(missionPlayer).describe("The team at the finish"),
			rank: boardPlace.describe(
				`${PLACE}. With \`player\`: absent on a run they were AFK for too long in`
			),
			rewards: z
				.array(z.string())
				.optional()
				.describe(
					"With `player`: what it gave them on top of its rating, as `rewards` of an opened run"
				),
		})
	),
	maps: z
		.array(z.string())
		.describe("Every map with a finished run, of the `player` when given"),
	missions: z
		.array(z.object({ id: z.string(), name: z.string() }))
		.describe(
			"The missions with a run on the map of `map` or `mission`; empty without them"
		),
	page: z.number(),
	pages: z.number(),
	servers: z
		.array(z.object({ id: z.string(), name: z.string() }))
		.describe("Every server with a finished run"),
	teams: z.array(z.number()).describe("Team sizes with a finished run"),
	total: z.number(),
});

const statFields = Object.fromEntries(
	MISSION_RUN_STAT_KEYS.map((stat) => [stat, z.number().optional()])
) as Record<MissionRunStat, z.ZodOptional<z.ZodNumber>>;
const runStats = z
	.object(statFields)
	.describe("Only what was saved; the others are absent, never a zero");

export const missionRunResponse = z.object({
	...runFields,
	lostTries: z.number().describe("Tries of a wave the team lost"),
	players: z
		.array(
			z.object({
				...missionPlayer.shape,
				finished: z
					.boolean()
					.describe("false: they left before the last wave was won"),
				rewards: z
					.array(z.string())
					.optional()
					.describe(
						'What the run gave them for new best times, players passed and first stars, and for what: "New PR, 12.4 s faster: +500 XP". Absent for nothing'
					),
				stats: runStats,
			})
		)
		.describe("The team at the finish first, the most damage first"),
	rank: boardPlace.describe(PLACE),
	stats: z
		.array(
			z.enum(MISSION_RUN_STAT_KEYS as [MissionRunStat, ...MissionRunStat[]])
		)
		.describe("The numbers this run was saved with"),
	tries: z
		.array(
			z.object({
				exact: exactTime,
				playedAt: z.string().describe("ISO time the try ended"),
				players: z.array(
					z.object({
						afk: missionPlayer.shape.afk,
						classes: missionPlayer.shape.classes,
						stats: runStats,
						steamId: z.string(),
					})
				),
				seconds: z.number(),
				stars: z
					.number()
					.optional()
					.describe("Absent when the wave was saved without them"),
				wave: z.number(),
				won: z.boolean(),
			})
		)
		.describe("Every try of every wave, in the order they were played"),
});

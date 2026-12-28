// Request and response schemas of the MvM records (./mission-times.ts, #1443).
// They document the wire shapes of @hype/contracts/mission-times for OpenAPI.
import { BALANCE_LIST_IDS } from "@hype/contracts/balance/lists";
import { MISSION_CLASSES } from "@hype/contracts/mission-runs";
import {
	MISSION_INVALID_REASONS,
	type MissionInvalidReason,
	UNKNOWN_VERSION,
} from "@hype/contracts/mission-times";
import { playerRefSchema } from "@hype/contracts/player-ref";
import { MISSION_TIERS } from "@hype/contracts/staff-map-pools";
import { z } from "zod";

const VERSION_CHOICE = new RegExp(
	`^(${UNKNOWN_VERSION}|(${BALANCE_LIST_IDS.join("|")}):\\d{1,10})$`,
	"u"
);

export const missionFile = z.string().trim().min(1).max(200);

/** A 0 or 1 of the address; without it the board picks. */
export const onOff = (value: "0" | "1" | undefined): boolean | undefined =>
	value === undefined ? undefined : value === "1";

/** `?map=` of the MvM missions. */
export const missionsQuery = z.object({
	map: missionFile
		.optional()
		.describe("Map name; without it every mission with a ranked time"),
});

/** The choices of an MvM mission's board. */
export const missionTimesQuery = z.object({
	extended: z
		.enum(["0", "1"])
		.optional()
		.describe("1: the board of runs with the extended upgrades"),
	invalid: z
		.enum(["0", "1"])
		.optional()
		.describe("1: the runs that do not count too, in `invalid`"),
	mission: missionFile.describe("The mission's popfile name"),
	season: z.coerce
		.number()
		.int()
		.min(1)
		.max(1000)
		.optional()
		.describe("Season number; without it all time"),
	team: z.coerce
		.number()
		.int()
		.min(1)
		.max(100)
		.optional()
		.describe("Players of the run (1: solo); without it any team size"),
	version: z
		.string()
		.regex(VERSION_CHOICE, "Invalid version")
		.optional()
		.describe(
			"Runs on this version of a weapon list only: `x1000:2`, or `unknown`; without it all versions"
		),
	x1000: z
		.enum(["0", "1"])
		.optional()
		.describe(
			"1: the x1000 board; 0: normal difficulty. Without both choices the first board with a time"
		),
});

const bestTime = (runs: string) =>
	z.number().nullable().describe(`The fastest time ${runs}; null without one`);

/** On times that are known to the millisecond (#1832). */
export const exactTime = z
	.literal(true)
	.optional()
	.describe("`seconds` is known to the millisecond; absent: whole seconds");

export const missionInvalid = z
	.object({
		reason: z.enum(
			Object.keys(MISSION_INVALID_REASONS) as [
				MissionInvalidReason,
				...MissionInvalidReason[],
			]
		),
		wave: z
			.number()
			.optional()
			.describe("The wave it happened in, 0 before the first"),
	})
	.describe("The first thing that made the run invalid");

const listVersion = {
	list: z.enum(BALANCE_LIST_IDS),
	version: z.number().describe("0: the config file of the server's version"),
};

/** On every run: its mods and the versions it was played on (#1845). */
export const missionPlayedOn = {
	mods: z
		.array(z.string())
		.optional()
		.describe("Run modifiers that were on; absent without any"),
	versions: z
		.object({
			lists: z
				.array(z.object(listVersion))
				.describe(
					"The weapon lists in use, as the server loaded them. One twice: it changed during the run"
				),
			mission: z
				.string()
				.optional()
				.describe("Fingerprint of the mission file"),
			server: z
				.string()
				.optional()
				.describe("Version of the game server's Titan files"),
		})
		.optional()
		.describe("Absent when the version is unknown"),
};

const bestStars = z.number().optional();

/** Per difficulty, named like the best times. */
export const missionBestStars = z.object({
	bestSeconds: bestStars,
	extendedBestSeconds: bestStars,
	extendedX1000BestSeconds: bestStars,
	x1000BestSeconds: bestStars,
});

const missionTimeMission = z.object({
	bestSeconds: bestTime("at normal difficulty"),
	exact: z
		.array(
			z.enum([
				"bestSeconds",
				"extendedBestSeconds",
				"extendedX1000BestSeconds",
				"x1000BestSeconds",
			])
		)
		.describe("The best times that are known to the millisecond"),
	extendedBestSeconds: bestTime("with the extended upgrades"),
	extendedX1000BestSeconds: bestTime("at x1000 with the extended upgrades"),
	id: z.string().describe("The mission's popfile name, lower case"),
	map: z.string(),
	name: z.string(),
	runs: z.number().describe("Ranked runs, all groups together"),
	stars: missionBestStars
		.optional()
		.describe(
			"The most stars of a ranked run, per difficulty; what was never saved with stars is absent"
		),
	tier: z.enum(MISSION_TIERS),
	tooShort: z
		.boolean()
		.optional()
		.describe(
			"true for a mission that is too short for rewards; absent for any other"
		),
	unused: z
		.boolean()
		.optional()
		.describe(
			"true for a mission no server plays any more; absent for any other"
		),
	waves: z.number().nullable().describe("null when it is not known"),
	x1000BestSeconds: bestTime("at x1000"),
});

export const missionTimesListResponse = z.object({
	items: z.array(missionTimeMission),
	map: z.string().nullable(),
	maps: z
		.array(
			z.object({
				map: z.string(),
				missions: z.number(),
				timed: z.number().describe("Missions with a ranked time"),
			})
		)
		.describe("Every map with missions, the ones with times first"),
});

/** How long a player was away. */
const missionAfk = z
	.object({
		counts: z
			.boolean()
			.describe(
				"false: AFK for more than half of it, so it does not count for them"
			),
		of: z.number().describe("Seconds they were alive in the fight"),
		seconds: z.number().describe("Seconds of them without input"),
		waves: z
			.number()
			.optional()
			.describe("Of a run: its won waves that do not count for them"),
	})
	.optional()
	.describe("Absent when they were never AFK, or when it was not counted");

/** A player of a run or a wave. */
export const missionPlayer = z.object({
	afk: missionAfk,
	classes: z
		.array(z.enum(MISSION_CLASSES))
		.optional()
		.describe("The classes they had; absent when it is not known"),
	player: playerRefSchema
		.nullable()
		.describe("null for a SteamID with no site profile"),
	steamId: z.string(),
	wavesPlayed: z
		.number()
		.optional()
		.describe(
			"Won waves that count for them; with `afk.waves` fewer than the run's waves: they joined midway"
		),
});
const missionPlayers = z.array(missionPlayer);

const runWaveFields = {
	exact: exactTime,
	seconds: z
		.number()
		.describe("Wave start to wave end, of the try that won it"),
	stars: z
		.number()
		.optional()
		.describe("Absent when the wave was saved without them"),
	wave: z.number(),
};

const missionTimeRow = z.object({
	...missionPlayedOn,
	completedAt: z.string().describe("ISO time the mission was finished"),
	creditGrade: z
		.string()
		.optional()
		.describe("Absent when the run was saved without one"),
	exact: exactTime,
	id: z.string().describe("The run's own id"),
	lostTries: z
		.number()
		.describe("Tries of a wave the team lost; they are not in the time"),
	players: missionPlayers.describe("The team at the finish"),
	rank: z.number(),
	seconds: z
		.number()
		.describe("The won waves added up: no breaks, no lost tries"),
	stars: z
		.number()
		.optional()
		.describe("Absent when the run was saved without them"),
	teamSize: z.number(),
	waves: z.number().optional().describe("Waves the mission has"),
	waveTimes: z
		.array(z.object(runWaveFields))
		.describe("The won waves of the run, in order"),
});

export const missionTimesResponse = z.object({
	extended: z
		.boolean()
		.describe("The board shown is the one of runs with the extended upgrades"),
	invalid: z
		.array(
			missionTimeRow.omit({ rank: true }).extend({ invalid: missionInvalid })
		)
		.optional()
		.describe(
			"With `invalid=1` the newest 25 runs that do not count: cheats, staff commands, skipped waves"
		),
	items: z.array(missionTimeRow),
	mission: missionTimeMission,
	missions: z
		.array(missionTimeMission)
		.describe("Every mission of the same map"),
	older: z
		.array(
			z.object({
				completedAt: z.string(),
				id: z.string().describe("The run's own id"),
				players: missionPlayers,
				seconds: z
					.number()
					.describe("The whole run, breaks and lost tries included"),
				teamSize: z.number(),
			})
		)
		.describe("Runs from before the ranked rules, without a rank"),
	season: z.number().nullable().describe("null for all time"),
	seasons: z.array(z.object({ name: z.string(), number: z.number() })),
	team: z.number().nullable().describe("null for any team size"),
	teams: z
		.array(z.number())
		.describe("Team sizes with ranked runs at this difficulty"),
	unknownVersions: z
		.number()
		.describe("Ranked runs of this group whose version is unknown"),
	version: z.string().nullable().describe("null for all versions"),
	versions: z
		.array(
			z.object({
				...listVersion,
				runs: z.number(),
				startedAt: z
					.string()
					.describe(
						"ISO time the version was saved; of version 0 its first run here"
					),
			})
		)
		.describe("Versions with ranked runs in this group, newest first"),
	waves: z
		.array(
			z.object({
				...runWaveFields,
				completedAt: z.string().describe("ISO time the wave was won"),
				players: missionPlayers,
				teamSize: z.number(),
			})
		)
		.describe("The best time of each wave"),
	x1000: z.boolean().describe("The board shown is the one of x1000 runs"),
});

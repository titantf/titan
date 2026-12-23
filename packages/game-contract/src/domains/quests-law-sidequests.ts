// quests-law: side quests (#865, random capture and escort events #670), short
// team quests ported from Renown that run inside titan-missions
// (titan-missions/sidequest-*.sp, docs/game/SIDEQUESTS.md): escort the
// Civilian, protect the Engineers, defend a spot, destroy, capture and hold,
// reach extraction (#1084), hold the line (#1085), a crit window (#1089),
// on MvM the giant hunt, money magnet, Sentry Buster, no upgrades round
// (#1086, #1087, #1088, #1090) and destroy the nest (#1181), revive the
// Medic (#1184), and the RED and BLU races (#941, #1186): hot zone, crate
// drop, wanted, king's guard, Merasmus' wager, pumpkin harvest, gold rush,
// duck hunt, intel heist and cart race.
// One at a time per server. The plugin runs the quest locally; the API
// records the running quest (`sidequests.start`, shown on the website's
// contracts page) and pays every contributor of a won quest
// (`sidequests.complete`). A failed quest only costs the reward.
import { z } from "zod";

import { ObjectIdString, SteamId64, UnixSeconds } from "../common";
import { defineEvent } from "../registry";

/** Side quest rules the API enforces. */
export const SIDEQUESTS = {
	/** Longest run between `startedAt` and the completion (plugin cap 1800). */
	maxSeconds: 1800,
	/** Highest base XP per contributor (`titan_sidequests_xp` and the per-kind `_xp` are clamped to it). */
	maxXp: 2000,
	/**
	 * Shortest run that can be rewarded. Real wins take as little as 7 s (a
	 * giant killed at once, a supply run won in 9 s), so this only stops a win
	 * sent with the start.
	 */
	minSeconds: 3,
	/** Rewarded side quests per player per hour (more are recorded, not paid). */
	perPlayerPerHour: 4,
} as const;

export const SIDEQUEST_KINDS = [
	"escort",
	"protect",
	"defend",
	"destroy",
	"capture",
	"extract",
	"line",
	"crits",
	"noupgrades",
	"giant",
	"money",
	"buster",
	"medic",
	"nest",
	"hotzone",
	"crate",
	"wanted",
	"king",
	"wager",
	"pumpkin",
	"goldrush",
	"ducks",
	"heist",
	"cart",
	"defuse",
	"tank",
	"sniper",
	"supply",
	"laststand",
	"fort",
	"target",
	"quiz",
	"typeword",
	"math",
	"mathlong",
	"class",
	"taunt",
	"build",
	"killtype",
	"pack",
	"memory",
	"seen",
	"unseen",
	"sentence",
	"reverse",
] as const;
export const SideQuestKind = z.enum(SIDEQUEST_KINDS);
export type SideQuestKind = z.infer<typeof SideQuestKind>;

/**
 * The quest's team. "both" is a race (#941): RED and BLU each try to win it;
 * it starts as "both" and ends as the winning team, or "both" when it fails.
 */
export const SideQuestTeam = z.enum(["red", "blue", "both"]);

/** Plugin-generated id of one run (`sq-<unix>-<hex>`), unique per server. */
const SideQuestRunKey = z
	.string()
	.regex(/^[A-Za-z0-9_-]{1,64}$/, "Invalid key");

export const SideQuestStartPayload = z.object({
	/** Unix seconds the quest's clock runs out. */
	endsAt: UnixSeconds,
	/** What the team has to do, as shown in game ("Escort the Civilian to the marker"). */
	goal: z.string().max(96),
	kind: SideQuestKind,
	runKey: SideQuestRunKey,
	startedAt: UnixSeconds,
	team: SideQuestTeam,
});
export type SideQuestStartPayload = z.infer<typeof SideQuestStartPayload>;

export const sidequestsStart = defineEvent({
	class: "progress",
	description:
		"A side quest started on this server (`sm_sidequest` or a random draw). Server-scoped. Recorded as a `GameSideQuestRun` so the website's contracts page can show the running quest until `endsAt` or its `sidequests.complete`. A repeated `runKey` is accepted and changes nothing.",
	domain: "quests-law",
	emitters: ["titan-missions"],
	limits: { perServerPerMinute: 6 },
	payload: SideQuestStartPayload,
	result: z.object({ runId: ObjectIdString }),
	serverScoped: true,
	type: "sidequests.start",
});

export const SideQuestCompletePayload = z
	.object({
		/** Humans of the owner team that helped (each paid on a win). */
		contributors: z.array(SteamId64).max(64),
		kind: SideQuestKind,
		outcome: z.enum(["won", "failed"]),
		runKey: SideQuestRunKey,
		startedAt: UnixSeconds,
		team: SideQuestTeam,
		/** Base XP per contributor on a win (0 when failed). */
		xp: z.number().int().min(0).max(SIDEQUESTS.maxXp),
	})
	.refine((p) => new Set(p.contributors).size === p.contributors.length, {
		message: "Duplicate contributor",
		path: ["contributors"],
	})
	// A won race names its winner, so the run is recorded for that team (#941).
	.refine((p) => p.outcome !== "won" || p.team !== "both", {
		message: "A won race needs the winning team",
		path: ["team"],
	});
export type SideQuestCompletePayload = z.infer<typeof SideQuestCompletePayload>;

export const SideQuestRewardSchema = z.object({
	steamId: SteamId64,
	xp: z.number().int().min(0),
});

export const sidequestsComplete = defineEvent({
	class: "value",
	description:
		"A side quest ended. Server-scoped. On `won` every contributor with a profile gets `xp` base XP (boosted server-side) through the reward kernel and the notice `sidequests.rewarded`; `failed` only closes the run. One completion per `runKey` (`DUPLICATE`), the run must last `SIDEQUESTS.minSeconds` to `maxSeconds` (`EXPIRED`), and a player is paid for at most `perPlayerPerHour` side quests an hour (later ones are recorded without XP).",
	domain: "quests-law",
	emitters: ["titan-missions"],
	limits: { perServerPerMinute: 6 },
	payload: SideQuestCompletePayload,
	referencedPlayers: (p) => p.contributors,
	result: z.object({
		rewards: z.array(SideQuestRewardSchema),
		runId: ObjectIdString,
	}),
	serverScoped: true,
	type: "sidequests.complete",
});

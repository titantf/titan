// quests-law: Team Contracts, one system (#1251). titan-missions runs one
// team contract at a time, drawn from one pool: a law objective goal (entry
// "goal", the team missions of `GET /missions/pool`) or one of the short team
// runs that used to be side quests (`SIDEQUEST_KINDS`). Both report through
// the same two events, are kept as the same run record and are paid by the
// same reward rule: XP and an item chance by difficulty
// (`TEAM_CONTRACT_REWARDS`), read by the server, the plugin's panel and the
// docs. The plugin never sends the XP.
//
// `missions.complete`, `sidequests.start` and `sidequests.complete` stay
// accepted until every server runs a plugin that sends these events.
import { z } from "zod";

import { ObjectIdString, SteamId64, UnixSeconds } from "../common";
import { defineEvent, defineTuning } from "../registry";
import {
	SIDEQUEST_KINDS,
	SIDEQUESTS,
	type SideQuestKind,
	SideQuestTeam,
} from "./quests-law-sidequests";

/** The entry whose goal is made of law objectives from the mission pool. */
export const TEAM_CONTRACT_GOAL = "goal" as const;

/** Every entry of the team contract pool. */
export const TEAM_CONTRACT_ENTRIES = [
	TEAM_CONTRACT_GOAL,
	...SIDEQUEST_KINDS,
] as const;
export const TeamContractEntry = z.enum(TEAM_CONTRACT_ENTRIES);
export type TeamContractEntry = z.infer<typeof TeamContractEntry>;

export const TEAM_CONTRACT_DIFFICULTIES = [
	"easy",
	"normal",
	"hard",
	"epic",
] as const;
export type TeamContractDifficulty =
	(typeof TEAM_CONTRACT_DIFFICULTIES)[number];

/** Difficulty of each entry; a new kind does not compile without one. */
export const TEAM_CONTRACT_DIFFICULTY: Readonly<
	Record<typeof TEAM_CONTRACT_GOAL | SideQuestKind, TeamContractDifficulty>
> = {
	build: "easy",
	buster: "normal",
	capture: "easy",
	cart: "normal",
	class: "easy",
	crate: "easy",
	crits: "easy",
	defend: "normal",
	defuse: "normal",
	destroy: "normal",
	ducks: "easy",
	escort: "normal",
	extract: "normal",
	fort: "hard",
	giant: "easy",
	goal: "epic",
	goldrush: "easy",
	heist: "normal",
	hotzone: "easy",
	killtype: "easy",
	king: "normal",
	laststand: "hard",
	line: "normal",
	math: "easy",
	mathlong: "easy",
	medic: "normal",
	memory: "easy",
	money: "easy",
	nest: "hard",
	noupgrades: "hard",
	pack: "easy",
	protect: "normal",
	pumpkin: "easy",
	quiz: "easy",
	reverse: "easy",
	seen: "easy",
	sentence: "easy",
	sniper: "normal",
	supply: "easy",
	tank: "hard",
	target: "normal",
	taunt: "easy",
	typeword: "easy",
	unseen: "easy",
	wager: "normal",
	wanted: "normal",
};

/**
 * The one reward rule: base XP (boosted server-side) and the percent chance
 * of one random item, for every contributor of a won team contract.
 */
export const TEAM_CONTRACT_REWARDS = {
	easyItemPercent: 10,
	easyXp: 500,
	epicItemPercent: 100,
	epicXp: 3500,
	hardItemPercent: 50,
	hardXp: 2000,
	normalItemPercent: 25,
	normalXp: 1000,
} as const;

export interface TeamContractReward {
	difficulty: TeamContractDifficulty;
	itemPercent: number;
	xp: number;
}

/** What each contributor of a won `entry` gets. */
export function teamContractReward(
	entry: TeamContractEntry
): TeamContractReward {
	const difficulty = TEAM_CONTRACT_DIFFICULTY[entry];
	return {
		difficulty,
		itemPercent: TEAM_CONTRACT_REWARDS[`${difficulty}ItemPercent` as const],
		xp: TEAM_CONTRACT_REWARDS[`${difficulty}Xp` as const],
	};
}

const entriesOf = (difficulty: TeamContractDifficulty): string =>
	TEAM_CONTRACT_ENTRIES.filter(
		(entry) => TEAM_CONTRACT_DIFFICULTY[entry] === difficulty
	).join(",");

const TEAM_CONTRACT_REWARDS_SP = `
/** Difficulty of a team contract entry: 0 easy, 1 normal, 2 hard, 3 epic (an unknown entry is easy). */
stock int TitanTeamContract_Difficulty(const char[] entry)
{
	char key[40];
	FormatEx(key, sizeof(key), ",%s,", entry);
	if (StrContains(",${entriesOf("normal")},", key) != -1)
	{
		return 1;
	}
	if (StrContains(",${entriesOf("hard")},", key) != -1)
	{
		return 2;
	}
	return StrContains(",${entriesOf("epic")},", key) != -1 ? 3 : 0;
}

/** Base XP each contributor of a won \`entry\` gets; the server pays it. */
stock int TitanTeamContract_Xp(const char[] entry)
{
	switch (TitanTeamContract_Difficulty(entry))
	{
		case 1: return TITAN_TEAM_CONTRACT_REWARDS_NORMAL_XP;
		case 2: return TITAN_TEAM_CONTRACT_REWARDS_HARD_XP;
		case 3: return TITAN_TEAM_CONTRACT_REWARDS_EPIC_XP;
	}
	return TITAN_TEAM_CONTRACT_REWARDS_EASY_XP;
}

/** Percent chance of one random item for each contributor of a won \`entry\`. */
stock int TitanTeamContract_ItemPercent(const char[] entry)
{
	switch (TitanTeamContract_Difficulty(entry))
	{
		case 1: return TITAN_TEAM_CONTRACT_REWARDS_NORMAL_ITEM_PERCENT;
		case 2: return TITAN_TEAM_CONTRACT_REWARDS_HARD_ITEM_PERCENT;
		case 3: return TITAN_TEAM_CONTRACT_REWARDS_EPIC_ITEM_PERCENT;
	}
	return TITAN_TEAM_CONTRACT_REWARDS_EASY_ITEM_PERCENT;
}
`;

export const teamContractRewardsTuning = defineTuning({
	description:
		"The one reward rule of Team Contracts (#1251): base XP (boosted server-side) and the percent chance of one random item for every contributor of a won team contract, by its difficulty. `TitanTeamContract_Difficulty`, `_Xp` and `_ItemPercent` give them for a pool entry.",
	domain: "quests-law",
	name: "TEAM_CONTRACT_REWARDS",
	sourcepawn: TEAM_CONTRACT_REWARDS_SP,
	values: TEAM_CONTRACT_REWARDS,
});

/** Bosses that RED and BLU beat together (#1274): a win can be both teams'. */
const TEAM_CONTRACT_BOSSES: ReadonlySet<TeamContractEntry> = new Set(["tank"]);

/** Objectives of a goal contract (`MISSIONS.maxObjectives`, pinned by a test). */
const MAX_OBJECTIVES = 3;
/** Humans a run can report (TF2 MAXPLAYERS). */
const MAX_HUMANS = 101;

/** Plugin-generated id of one run (`tc-<unix>-<hex>`), unique per server. */
const TeamContractRunKey = z
	.string()
	.regex(/^[A-Za-z0-9_-]{1,64}$/, "Invalid key");

export const TeamContractStartPayload = z
	.object({
		/** Unix seconds the contract's clock runs out. */
		endsAt: UnixSeconds,
		entry: TeamContractEntry,
		/** What the team has to do, as shown in game. */
		goal: z.string().max(160),
		runKey: TeamContractRunKey,
		startedAt: UnixSeconds,
		/** "both" when RED and BLU each try to win it. */
		team: SideQuestTeam,
	})
	.refine((p) => p.entry !== TEAM_CONTRACT_GOAL || p.team === "both", {
		message: "A goal contract is for both teams",
		path: ["team"],
	});
export type TeamContractStartPayload = z.infer<typeof TeamContractStartPayload>;

export const teamcontractsStart = defineEvent({
	class: "progress",
	description:
		"A team contract started on this server, drawn by the timed system or by staff (`sm_forcecontract`). Server-scoped. `entry` is its place in the one pool: `goal` (law objectives) or a former side quest kind. Recorded as a `GameSideQuestRun` until its `teamcontracts.complete` or `endsAt`. A repeated `runKey` is accepted and changes nothing.",
	domain: "quests-law",
	emitters: ["titan-missions"],
	limits: { perServerPerMinute: 6 },
	payload: TeamContractStartPayload,
	result: z.object({ runId: ObjectIdString }),
	serverScoped: true,
	type: "teamcontracts.start",
});

/** The law objectives of a won goal contract; checked like `missions.complete`. */
export const TeamContractObjectives = z
	.object({
		/** Final goals: one per objective (single) or the playing-to score (scoring). */
		goals: z
			.array(z.number().int().min(1).max(1_000_000_000))
			.min(1)
			.max(MAX_OBJECTIVES),
		mode: z.enum(["single", "scoring"]),
		/** `GameMissionDef.key` of each objective (from `GET /missions/pool`). */
		objectives: z
			.array(z.string().regex(/^[A-Za-z0-9_-]{1,64}$/))
			.min(1)
			.max(MAX_OBJECTIVES),
		/** Peak humans on RED/BLU during the run that `goals` are based on. */
		peakHumans: z.number().int().min(0).max(MAX_HUMANS),
	})
	.refine(
		(p) => p.goals.length === (p.mode === "scoring" ? 1 : p.objectives.length),
		{
			message: "One goal per objective (single) or one playing-to (scoring)",
			path: ["goals"],
		}
	)
	.refine((p) => new Set(p.objectives).size === p.objectives.length, {
		message: "Duplicate objective",
		path: ["objectives"],
	});
export type TeamContractObjectives = z.infer<typeof TeamContractObjectives>;

export const TeamContractCompletePayload = z
	.object({
		/** Humans of the winning team that helped (each paid on a win). */
		contributors: z.array(SteamId64).max(64),
		entry: TeamContractEntry,
		/** Law objectives of a won `goal` contract; absent for everything else. */
		objectives: TeamContractObjectives.optional(),
		outcome: z.enum(["won", "failed"]),
		runKey: TeamContractRunKey,
		startedAt: UnixSeconds,
		/**
		 * The winning team. "both" for a two-team contract nobody won, and for a
		 * boss both teams beat together (#1274): its helpers on both are paid.
		 */
		team: SideQuestTeam,
	})
	.refine((p) => new Set(p.contributors).size === p.contributors.length, {
		message: "Duplicate contributor",
		path: ["contributors"],
	})
	.refine(
		(p) =>
			p.outcome !== "won" ||
			p.team !== "both" ||
			TEAM_CONTRACT_BOSSES.has(p.entry),
		{
			message: "A won contract needs the winning team",
			path: ["team"],
		}
	)
	.refine(
		(p) =>
			(p.objectives !== undefined) ===
			(p.entry === TEAM_CONTRACT_GOAL && p.outcome === "won"),
		{
			message: "Only a won goal contract carries objectives",
			path: ["objectives"],
		}
	);
export type TeamContractCompletePayload = z.infer<
	typeof TeamContractCompletePayload
>;

export const TeamContractRewardSchema = z.object({
	itemId: ObjectIdString.nullable(),
	itemName: z.string(),
	itemQuality: z.string(),
	steamId: SteamId64,
	xp: z.number().int().min(0),
});

export const teamcontractsComplete = defineEvent({
	class: "value",
	description: `A team contract ended. Server-scoped. On \`won\` every contributor with a profile gets the reward of the entry's difficulty (\`TEAM_CONTRACT_REWARDS\`: base XP, boosted server-side, and the chance of one random item) through the reward kernel, one entry in their contract history and the notice \`teamcontracts.rewarded\`; \`failed\` only closes the run. One completion per \`runKey\` (\`DUPLICATE\`). A former side quest must last ${SIDEQUESTS.minSeconds} to ${SIDEQUESTS.maxSeconds} seconds (\`EXPIRED\`) and pays a player at most ${SIDEQUESTS.perPlayerPerHour} times an hour (later wins are recorded without a reward). A won \`goal\` contract is checked exactly like \`missions.complete\` (\`EXPIRED\`, \`NOT_ENOUGH_PLAYERS\`, \`TOO_SOON\`, \`UNKNOWN_OBJECTIVE\`, \`GOAL_TOO_LOW\`).`,
	domain: "quests-law",
	emitters: ["titan-missions"],
	limits: { perServerPerMinute: 6 },
	payload: TeamContractCompletePayload,
	referencedPlayers: (p) => p.contributors,
	result: z.object({
		rewards: z.array(TeamContractRewardSchema),
		runId: ObjectIdString,
	}),
	serverScoped: true,
	type: "teamcontracts.complete",
});

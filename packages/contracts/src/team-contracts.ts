// Team contracts (titantf/titan#1251): the names of every entry of the one
// pool, and the ones running on the game servers right now for the Team tab of
// the Contracts page. A server starts a team contract by itself
// (docs/game/SIDEQUESTS.md) and reports it through `teamcontracts.start` and
// `teamcontracts.complete`.
import { z } from "zod";

/**
 * Every entry of the pool, `goal` (law objectives) first: the same list as
 * `TEAM_CONTRACT_ENTRIES` of `@hype/game-contract` (pinned by a server test).
 */
export const TEAM_CONTRACT_KINDS = [
	"goal",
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
] as const;

/** What every helper of a won contract gets, by its difficulty. */
export const teamContractRewardSchema = z.object({
	difficulty: z.enum(["easy", "normal", "hard", "epic"]),
	/** Percent chance of one random item. */
	itemPercent: z.number(),
	/** Base XP, before boosts. */
	xp: z.number(),
});

export const runningTeamContractSchema = z.object({
	/** steam://connect target of the server. */
	connect: z.string(),
	endsAt: z.string(),
	/** One line the game wrote ("Walk the Civilian to the marker"). */
	goal: z.string(),
	kind: z.enum(TEAM_CONTRACT_KINDS),
	reward: teamContractRewardSchema,
	/** Display name of the server. */
	server: z.string(),
	startedAt: z.string(),
	/** "both" when RED and BLU each try to win it (#941). */
	team: z.enum(["red", "blue", "both"]),
});

export const runningTeamContractsSchema = z.object({
	contracts: z.array(runningTeamContractSchema),
	now: z.string(),
});

export type TeamContractKind = (typeof TEAM_CONTRACT_KINDS)[number];
export type TeamContractRewardView = z.infer<typeof teamContractRewardSchema>;
export type RunningTeamContract = z.infer<typeof runningTeamContractSchema>;
export type RunningTeamContracts = z.infer<typeof runningTeamContractsSchema>;

/** Player-facing name of each entry. */
export const TEAM_CONTRACT_NAMES: Record<TeamContractKind, string> = {
	buster: "Stop the Sentry Buster",
	capture: "Capture and hold",
	cart: "Cart race",
	crate: "Crate drop",
	crits: "Crit window",
	defend: "Defend the spot",
	defuse: "Defuse the bomb",
	destroy: "Destroy",
	ducks: "Duck hunt",
	escort: "Civilian escort",
	extract: "Reach extraction",
	fort: "Defend the fort",
	giant: "Giant hunt",
	goal: "Team objectives",
	goldrush: "Gold rush",
	heist: "Intel heist",
	hotzone: "Hold the hot zone",
	king: "King's guard",
	laststand: "Last stand",
	line: "Hold the line",
	medic: "Revive the Medic",
	money: "Money magnet",
	nest: "Destroy the nest",
	noupgrades: "No upgrades round",
	protect: "Protect the Engineers",
	pumpkin: "Pumpkin harvest",
	sniper: "Sniper nest",
	supply: "Supply run",
	tank: "Stop the rogue Tank",
	wager: "Merasmus' wager",
	wanted: "Wanted",
};

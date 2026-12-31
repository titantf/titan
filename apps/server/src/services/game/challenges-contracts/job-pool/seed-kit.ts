// The parts of the job pool data (the lists in ./index.ts, #853): stars, what a job of each star pays, how long a player
// has, and short builders for its goals. Every goal is a LAW code a titan
// plugin sends today (scripts/game/job-pool.test.ts checks each one), with the
// legacy parameter grammar of ../side-contracts-data.
import type { SideTaskSeed } from "../side-contracts-data";

export interface JobSeed {
	description: string;
	/** Stars on the card. 4: a guild contract. */
	level: 1 | 2 | 3 | 4;
	name: string;
	tasks: SideTaskSeed[];
}

const DAY_SECONDS = 86_400;

/**
 * What each star pays and how long a taken job runs. One star is about an
 * hour of play, two an evening, three a weekend, on the scale of the jobs the
 * board had before (side contracts pay 2 to 3 credits and 600 to 800 XP, the
 * Halloween jobs 5 to 10 credits and 2,500 to 5,000 XP). Guild contracts are
 * a week of play.
 */
export const JOB_LEVELS = {
	1: { credits: 2, timeLimitSeconds: DAY_SECONDS, xp: 800 },
	2: { credits: 5, timeLimitSeconds: 2 * DAY_SECONDS, xp: 2500 },
	3: { credits: 10, timeLimitSeconds: 3 * DAY_SECONDS, xp: 5000 },
	4: { credits: 20, timeLimitSeconds: 7 * DAY_SECONDS, xp: 10_000 },
} as const;

/** Map rules: any map whose name contains the text. */
export const ORANGE = "*orange*";
/** Boss fights: `vsh_dr_` maps play Deathrun, which has no boss (#5949). */
export const BOSS_MAPS = "*vsh_*,*ff2_*,!NOT*vsh_dr_*";
export const MVM = "*mvm_*";
export const MACHINE_ATTACKS = "mvm_ma_ep*";

export const ROBOTS = "robot!ENEMY";
/** Giant robots, by the words legacy rules used (@hype/game-contract giant.ts). */
export const GIANTS =
	"robot!ENEMY,name;*Giant,name;*Super,name;*Major,name;*Colonel,name;*Titan";
/** TF2 kill types: 1 a headshot, 2 a backstab. */
export const HEADSHOT = "killtype;1";
export const BACKSTAB = "killtype;2";

export type JobClass =
	| "scout"
	| "soldier"
	| "pyro"
	| "demoman"
	| "heavy"
	| "engineer"
	| "medic"
	| "sniper"
	| "spy";

/** "Played as this class", plus more rules. */
export const as = (cls: JobClass, ...more: string[]): string =>
	[`${cls}!SELF`, ...more].join(",");

/** "With one of these weapon classes". */
export const using = (...weapons: string[]): string =>
	weapons.map((weapon) => `weaponclass;${weapon}`).join(",");

/** One point per streak of `length` kills in one life; then a new streak starts. */
export const streak = (length: number): string => `onelife;${length - 1}`;

/** One goal. `#` in the text is the count. */
export const task = (
	module: string,
	goal: number,
	text: string,
	limit: { map?: string; parameters?: string } = {}
): SideTaskSeed => ({
	description: text.replace("#", goal.toLocaleString("en-US")),
	goal,
	module,
	...limit,
});

/** "Go on a 5-kill streak in one life # times", as one class or any. */
export const streaks = (
	goal: number,
	length: number,
	cls?: JobClass
): SideTaskSeed =>
	task(
		"kill",
		goal,
		`Go on a ${length}-kill streak in one life # times${cls ? ` as ${CLASS_NAMES[cls]}` : ""}`,
		{ parameters: cls ? as(cls, streak(length)) : streak(length) }
	);

const CLASS_NAMES: Record<JobClass, string> = {
	demoman: "Demoman",
	engineer: "Engineer",
	heavy: "Heavy",
	medic: "Medic",
	pyro: "Pyro",
	scout: "Scout",
	sniper: "Sniper",
	soldier: "Soldier",
	spy: "Spy",
};

/** "Get # kills as Scout". */
export const kills = (goal: number, cls: JobClass): SideTaskSeed =>
	task("kill", goal, `Get # kills as ${CLASS_NAMES[cls]}`, {
		parameters: as(cls),
	});

/** One job. */
export const job = (
	name: string,
	level: JobSeed["level"],
	description: string,
	...tasks: SideTaskSeed[]
): JobSeed => ({ description, level, name, tasks });

// Who counts as an enemy in a task (titantf/titan#1607): real players only,
// unless the task itself is about robots. This is the one default for daily,
// Campaign, Side, class, guild and market contracts and for challenges, on the
// website and in the game. A new contract needs nothing for it: to count bots
// its rule must say so (`target.kind: "robot"`, or an MvM mode or map), or its
// text must name them. In Zombie Mod alone bots count as well: they fill both
// sides there, and they are the zombies and the humans of the round (#5206).
// The stored rows stay as they are, so contracts players
// already hold follow it too. Team missions and community goals keep the rule
// they are stored with; only their text says who counts (`toldTask`).

/** What this needs of a Titan Law filter (the stored one or the hub's). */
export interface BotLaw {
	gamemodes?: { any?: string[]; none?: string[] };
	maps?: { any?: { pattern: string }[] };
	target?: {
		giant?: boolean;
		kind?: "robot" | "human";
		model?: unknown;
		modelScale?: unknown;
		name?: unknown;
		names?: unknown[];
		sameTeam?: boolean;
		self?: boolean;
	};
}

export interface BotTask<T extends BotLaw> {
	/** Other words of the same task: a challenge has a name and a text. */
	about?: string | null;
	filter: T;
	/** The most bytes the text may have, where the game has a fixed size. */
	max?: number;
	/** The law module code: "kill", "damage". */
	module: string;
	text: string;
}

/** The modules that are something done to one enemy. */
const ENEMY_MODULES = new Set([
	"absorb_damage",
	"assist",
	"assist_crit",
	"assist_kill_airborne",
	"assist_kill_airborne_while",
	"assist_minicrit",
	"assist_sentry",
	"backstab_block",
	"boss_death",
	"capture_block",
	"damage",
	"deflect",
	"destroy_building",
	"destroy_building_while",
	"direct_projectile",
	"dominate",
	"headshot_damage",
	"ignite",
	"kill",
	"kill_airborne",
	"kill_airborne_while",
	"kill_all",
	"kill_capper",
	"kill_crit",
	"kill_environment",
	"kill_minicrit",
	"kill_rocketjump",
	"kill_sentry",
	"kill_silent",
	"outlive",
	"sap_building",
	"stomp",
	"stun",
]);

/** The modes where every enemy is a robot, as the servers name them. */
export const ROBOT_MODES: readonly string[] = [
	"MvM",
	"Machine Attacks",
	"Attack on Teufort",
];
/** The same as rules: `*x*` is any mode or server type with x in its name. */
const ROBOT_MODE_RULES = ROBOT_MODES.map((mode) => `*${mode}*`);

const ROBOT_MODE = /attack on teufort|machine attacks|mann vs|mvm/iu;
const ROBOT_WORDS =
	/\b(?:attack on teufort|bots?|giants?|machine attacks|mann vs\.? machine|mvm|robots?|sentry busters?|tanks?|waves?)\b/iu;
const DODGEBALL = /dodgeball/iu;
const ZOMBIE_MOD = /zombie mod/iu;
/** Stand-ins that match no mode: the task counts nothing anywhere. */
const NO_MODE = /^(?:!|paused$)/iu;

/** A text that names the fight, so it can say who counts. */
const FIGHT_WORDS =
	/\b(?:absorb|airborne|assists?|backstab\w*|block\w*|buildings?|crit\w*|damage|deflect|defend|destroy|dominat\w*|eliminat\w*|enem(?:y|ies)|headshot\w*|kills?|on fire|opponents?|outlive|players?|reflect|sap|sentr(?:y|ies)|stomp|stun)\b/iu;
/**
 * A text that names another target already: "robots", "the boss", "rockets".
 * One "rocket" is a weapon: "Rocket Launcher".
 */
const NAMED_TARGETS =
	/\b(?:bombs?|boss(?:es)?|bots?|busters?|giants?|humans?|machines?|mann|mvm|mvps?|robots?|rockets|skeletons?|supply drops?|tanks?|zombies?)\b/iu;
const PLAYERS = /\b(?:enemy )?players\b/iu;
const MVM_MAP = /^mvm_/iu;
const CAPITAL = /^[A-Z]/u;
const REAL_PLAYERS = /\breal (?:enemy )?players?\b/iu;
const BUILDINGS = /^(?:destroy|sap)_building/u;

const isRobotMode = (mode: string) => ROBOT_MODE.test(mode);
/** Does the rule name its place, and is that MvM and the like alone? */
function robotPlace({ gamemodes, maps }: BotLaw): boolean {
	const modes = gamemodes?.any ?? [];
	const names = maps?.any ?? [];
	return (
		(modes.length > 0 && modes.every(isRobotMode)) ||
		(names.length > 0 && names.every((map) => MVM_MAP.test(map.pattern)))
	);
}

type Told = Pick<BotTask<BotLaw>, "about" | "filter" | "module" | "text">;

/** Is this task about robots or MvM: by its target, its place or its words? */
export function isRobotTask({ about, filter, text }: Told): boolean {
	const { target } = filter;
	return (
		target?.kind === "robot" ||
		target?.giant !== undefined ||
		Boolean(target?.model ?? target?.modelScale) ||
		Boolean(target?.name) ||
		Boolean(target?.names?.length) ||
		robotPlace(filter) ||
		ROBOT_WORDS.test(`${text} ${about ?? ""}`)
	);
}

/** Is this something done to an enemy (not to a teammate or oneself)? */
const isFight = ({ filter: { gamemodes, target }, module }: Told): boolean =>
	ENEMY_MODULES.has(module) &&
	!(target?.sameTeam || target?.self) &&
	!gamemodes?.any?.some((mode) => NO_MODE.test(mode)) &&
	// A fresh dodgeball rocket belongs to nobody, so it can't be a player's.
	!(module === "deflect" && gamemodes?.any?.every((m) => DODGEBALL.test(m)));

/** Does the rule count in Zombie Mod alone? */
const isZombieMod = ({ gamemodes }: BotLaw): boolean =>
	Boolean(gamemodes?.any?.length) &&
	(gamemodes?.any ?? []).every((mode) => ZOMBIE_MOD.test(mode));

/**
 * The rule as it counts. A fight is with real players, and never in the robot
 * modes. A task about robots keeps its target and counts in those modes only.
 * One of Zombie Mod counts everybody on the other side.
 */
export function countedFilter<T extends BotLaw>(task: BotTask<T>): T {
	const { filter } = task;
	if (!isFight(task)) {
		return filter;
	}
	const { gamemodes, target }: BotLaw = filter;
	if (isRobotTask(task)) {
		return gamemodes?.any?.length || robotPlace(filter)
			? filter
			: { ...filter, gamemodes: { ...gamemodes, any: [...ROBOT_MODE_RULES] } };
	}
	if (isZombieMod(filter)) {
		return {
			...filter,
			target: { sameTeam: false, self: false, ...target },
		};
	}
	const none = new Set([...(gamemodes?.none ?? []), ...ROBOT_MODE_RULES]);
	return {
		...filter,
		gamemodes: { ...gamemodes, none: [...none] },
		target: { sameTeam: false, self: false, ...target, kind: "human" },
	};
}

/** Does this rule count real players only, as `countedFilter` writes it? */
export const isPlayersOnly = ({ gamemodes, target }: BotLaw): boolean =>
	target?.kind === "human" &&
	!(target.sameTeam || target.self) &&
	ROBOT_MODE_RULES.every((rule) => gamemodes?.none?.includes(rule));

/** The filter without the robot modes left out: the words say it shorter. */
export function withoutRobotModes<T extends BotLaw>(filter: T): T {
	if (!isPlayersOnly(filter)) {
		return filter;
	}
	const none = filter.gamemodes?.none?.filter(
		(rule) => !ROBOT_MODE_RULES.includes(rule)
	);
	return { ...filter, gamemodes: { ...filter.gamemodes, none } };
}

/**
 * Whether the text of this task should say who counts: "any" (bots count),
 * "human" (real players only), or null when it is no fight with enemies or
 * names its target already.
 */
export function botRule(task: Told): "any" | "human" | null {
	const { about, filter, text } = task;
	if (
		!(isFight(task) && FIGHT_WORDS.test(text)) ||
		NAMED_TARGETS.test(`${text} ${about ?? ""}`) ||
		isRobotTask(task)
	) {
		return null;
	}
	return filter.target?.kind === "human" ? "human" : "any";
}

const bytes = (text: string) => new TextEncoder().encode(text).length;

/** The text that says who counts, a note before a full stop at the end. */
export function withBotNote(
	text: string,
	rule: "any" | "human",
	module = ""
): string {
	if (rule === "human" && REAL_PLAYERS.test(text)) {
		return text;
	}
	if (rule === "human" && PLAYERS.test(text)) {
		// "Eliminate 20 Players" reads "Eliminate 20 Real Players".
		return text.replace(PLAYERS, (who) =>
			CAPITAL.test(who) ? `Real ${who}` : `real ${who}`
		);
	}
	const people = BUILDINGS.test(module) ? "of real players" : "real players";
	const note = rule === "any" ? " (bots count)" : ` (${people})`;
	return text.endsWith(".") ? `${text.slice(0, -1)}${note}.` : text + note;
}

/** The task's text with who counts in its rule; the rule stays as it is. */
export function toldTask(task: BotTask<BotLaw>): string {
	const rule = botRule(task);
	const text = rule ? withBotNote(task.text, rule, task.module) : task.text;
	return task.max && bytes(text) > task.max ? task.text : text;
}

/** The task as it counts and reads for players: its filter and its text. */
export function botTask<T extends BotLaw>(
	task: BotTask<T>
): { filter: T; text: string } {
	const filter = countedFilter(task);
	return { filter, text: toldTask({ ...task, filter }) };
}

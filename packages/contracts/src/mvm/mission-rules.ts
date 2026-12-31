// What a mission sent in for review may hold (#1490): the keys of every kind
// of block, and what each value must look like. An allow-list: rafmod reads
// many more keys, some of which run scripts, load files or fire map inputs,
// so a key that is not here is refused. Keys are lower case. The check:
// ./mission-safety.
import {
	BEHAVIORS,
	BOT_ATTRIBUTES,
	BOT_CLASSES,
	OBJECTIVES,
	SKILLS,
	WEAPON_RESTRICTIONS,
} from "./mission";
import { MISSION_ATTRIBUTES } from "./mission-attributes";

export type BlockKind =
	| "addCond"
	| "bot"
	| "characterAttributes"
	| "events"
	| "itemAttributes"
	| "mission"
	| "mob"
	| "randomChoice"
	| "schedule"
	| "sentryGun"
	| "squad"
	| "tank"
	| "template"
	| "templates"
	| "wave"
	| "waveSpawn";

/** The outputs Valve's own missions have: of a wave, and of a tank. */
export type RelayRule =
	"deadRelay" | "deployRelay" | "doneRelay" | "startRelay";

/**
 * `file` is a sound, script sound or icon name; a relay rule is an
 * output of Valve's own missions, which may only trigger that one relay.
 */
export type ValueRule =
	| RelayRule
	| "file"
	| "flag"
	| "number"
	| "text"
	| { block: BlockKind }
	| { choice: readonly string[] };

type Rules = ReadonlyMap<string, ValueRule>;

const FLAGS = ["0", "1", "false", "no", "true", "yes"] as const;

/** What a block may send in, one inside the other in squads and picks. */
const SPAWNERS = {
	mob: { block: "mob" },
	randomchoice: { block: "randomChoice" },
	sentrygun: { block: "sentryGun" },
	squad: { block: "squad" },
	tank: { block: "tank" },
	tfbot: { block: "bot" },
} as const;

const BOT = {
	// Rafmod: a condition (Kritz, speed boost) the robot spawns with.
	addcond: { block: "addCond" },
	attributes: { choice: BOT_ATTRIBUTES },
	autojumpmax: "number",
	autojumpmin: "number",
	behaviormodifiers: { choice: BEHAVIORS },
	characterattributes: { block: "characterAttributes" },
	class: { choice: [...BOT_CLASSES, "Heavy"] },
	classicon: "file",
	eventchangeattributes: { block: "events" },
	health: "number",
	item: "text",
	itemattributes: { block: "itemAttributes" },
	maxvisionrange: "number",
	name: "text",
	scale: "number",
	skill: { choice: SKILLS },
	tag: "text",
	teleportwhere: "text",
	template: "text",
	// Rafmod: the mercenary model instead of the robot's.
	usehumanmodel: "flag",
	weaponrestrictions: { choice: WEAPON_RESTRICTIONS },
} as const;

const WAVE_SPAWN = {
	...SPAWNERS,
	donewarningsound: "file",
	firstspawnwarningsound: "file",
	lastspawnwarningsound: "file",
	maxactive: "number",
	name: "text",
	randomspawn: "flag",
	spawncount: "number",
	startwavewarningsound: "file",
	support: { choice: [...FLAGS, "limited"] },
	template: "text",
	totalcount: "number",
	totalcurrency: "number",
	waitbeforestarting: "number",
	waitbetweenspawns: "number",
	waitbetweenspawnsafterdeath: "number",
	waitforalldead: "text",
	waitforallspawned: "text",
	where: "text",
} as const;

const rules = (table: Readonly<Record<string, ValueRule>>): Rules =>
	new Map(Object.entries(table));

/** The keys of each block, without the blocks whose keys are names. */
const RULES: Readonly<Record<BlockKind, Rules>> = {
	addCond: rules({
		delay: "number",
		duration: "number",
		index: "number",
		name: "text",
	}),
	bot: rules(BOT),
	characterAttributes: rules({}),
	events: rules({}),
	itemAttributes: rules({ itemname: "text" }),
	mission: rules({
		...SPAWNERS,
		beginatwave: "number",
		cooldowntime: "number",
		desiredcount: "number",
		initialcooldown: "number",
		objective: { choice: OBJECTIVES },
		runforthismanywaves: "number",
		where: "text",
	}),
	mob: rules({ ...SPAWNERS, count: "number" }),
	randomChoice: rules(SPAWNERS),
	schedule: rules({
		addsentrybusterwhendamagedealtexceeds: "number",
		addsentrybusterwhenkillcountexceeds: "number",
		advanced: "flag",
		canbotsattackwhileinspawnroom: "flag",
		eventpopfile: { choice: ["Halloween"] },
		fixedrespawnwavetime: "flag",
		isendless: "flag",
		mission: { block: "mission" },
		respawnwavetime: "number",
		startingcurrency: "number",
		templates: { block: "templates" },
		wave: { block: "wave" },
	}),
	sentryGun: rules({ level: "number" }),
	squad: rules({
		...SPAWNERS,
		formationsize: "number",
		shouldpreservesquad: "flag",
	}),
	tank: rules({
		health: "number",
		name: "text",
		onbombdroppedoutput: "deployRelay",
		onkilledoutput: "deadRelay",
		skin: "number",
		speed: "number",
		startingpathtracknode: "text",
	}),
	template: rules({ ...WAVE_SPAWN, ...BOT }),
	templates: rules({}),
	wave: rules({
		checkpoint: "flag",
		description: "text",
		doneoutput: "doneRelay",
		sound: "file",
		startwaveoutput: "startRelay",
		waitwhendone: "number",
		wavespawn: { block: "waveSpawn" },
	}),
	waveSpawn: rules(WAVE_SPAWN),
};

/** A name a maker gives a template or a change of robots. */
const NAME_RE = /^[\w .+'()&-]{1,64}$/;

/** The rule of `key` in a block of this kind; null when it is not allowed. */
export function ruleOf(kind: BlockKind, key: string): ValueRule | null {
	if (kind === "templates" || kind === "events") {
		const block = kind === "templates" ? "template" : "bot";
		return NAME_RE.test(key) && key.trim() ? { block } : null;
	}
	const lower = key.toLowerCase();
	const attributes =
		kind === "characterAttributes" || kind === "itemAttributes";
	if (attributes && MISSION_ATTRIBUTES.has(lower)) {
		return "number";
	}
	return RULES[kind].get(lower) ?? null;
}

const NUMBER_RE = /^-?(?:\d{1,12}(?:\.\d{0,12})?|\.\d{1,12})s?$/;
/** Printable ASCII without the quote and the backslash. */
const TEXT_RE = /^[ !#-[\]-~]{0,255}$/;
const FILE_RE = /^[\w ./#*()<>^=|-]{0,255}$/;

const isOneOf = (list: readonly string[], value: string) =>
	list.some((entry) => entry.toLowerCase() === value.toLowerCase());

/** What is wrong with a plain value, after the key's name; null when fine. */
export function valueProblem(
	rule: Exclude<ValueRule, { block: BlockKind } | RelayRule>,
	value: string
): string | null {
	const text = value.trim();
	if (typeof rule === "object") {
		return isOneOf(rule.choice, text)
			? null
			: `must be one of ${rule.choice.join(", ")}`;
	}
	if (rule === "flag") {
		return isOneOf(FLAGS, text) ? null : "must be 1 or 0";
	}
	if (rule === "number") {
		return NUMBER_RE.test(text) ? null : "must be a number";
	}
	if (rule === "file") {
		return FILE_RE.test(value) && !value.includes("..")
			? null
			: "is not a sound or icon name";
	}
	return TEXT_RE.test(value)
		? null
		: "can only have English letters, numbers and signs, up to 255, without quotes, line breaks or a backslash";
}

// Plain words for a Titan Law rule. A quest (and a contract task) is stored
// as a module code plus parameters; this writes the objective a player reads
// from that data, so a new quest needs no hand-written text and the text can
// never say something else than the rule counts. Goals stay exact
// ("Deal 12,345 damage"): a player needs the real target, not "12.3K".

import type { LawRule, LawTargetFilter, TfClassName } from "./contracts-hub";

import { LAST_LIFE_MODES } from "./game-modes";
import {
	botRule,
	isPlayersOnly,
	ROBOT_MODES,
	withBotNote,
	withoutRobotModes,
} from "./law-bots";
import { plainMaps, ruleNotes } from "./law-notes";
import { fullNumber as formatNumber } from "./number-format";

interface Words {
	many: string;
	one: string;
}

type Phrase = (n: number, target: Words) => string;

const amount = (n: number, words: Words) =>
	`${formatNumber(n)} ${n === 1 ? words.one : words.many}`;
const w = (one: string, many = `${one}s`): Words => ({ many, one });

/** Defeat the Legends (#1715): by number, the roster has the names. */
const helpDestroyLegend = (numeral: string, n: number) =>
	`Help destroy Legend ${numeral}${n === 1 ? "" : ` ${formatNumber(n)} times`}`;

/** Sentences for the common modules. Any other module uses its description. */
const PHRASES: Record<string, Phrase> = {
	absorb_damage: (n, t) => `Take ${formatNumber(n)} damage from ${t.many}`,
	assist: (n) => `Assist in ${amount(n, w("kill"))}`,
	capture_block: (n) => `Block ${amount(n, w("capture"))}`,
	capture_flag: (n) => `Capture the intelligence ${amount(n, w("time"))}`,
	capture_point: (n) => `Capture ${amount(n, w("control point"))}`,
	complete_quest: (n) => `Complete ${amount(n, w("daily contract"))}`,
	damage: (n, t) => `Deal ${formatNumber(n)} damage to ${t.many}`,
	damage_skeleton: (n) => `Deal ${formatNumber(n)} damage to skeletons`,
	damage_tank: (n) => `Deal ${formatNumber(n)} damage to tanks`,
	defeat_boss: (n) => `Defeat ${amount(n, w("boss", "bosses"))}`,
	deflect: (n) => `Reflect ${amount(n, w("projectile"))}`,
	deploy_ubercharge: (n) => `Use ${amount(n, w("ÜberCharge"))}`,
	destroy_australium: (n) => `Destroy ${amount(n, w("Australium robot"))}`,
	destroy_building: (n) => `Destroy ${amount(n, w("building"))}`,
	destroy_cursed: (n) => `Destroy ${amount(n, w("Cursed robot"))}`,
	destroy_legend_1: (n) => helpDestroyLegend("I", n),
	destroy_legend_2: (n) => helpDestroyLegend("II", n),
	destroy_legend_3: (n) => helpDestroyLegend("III", n),
	destroy_legend_4: (n) => helpDestroyLegend("IV", n),
	destroy_legend_5: (n) => helpDestroyLegend("V", n),
	destroy_legend_6: (n) => helpDestroyLegend("VI", n),
	destroy_legend_7: (n) => helpDestroyLegend("VII", n),
	destroy_overclocked: (n) => `Destroy ${amount(n, w("Overclocked robot"))}`,
	destroy_tank: (n) => `Destroy ${amount(n, w("tank"))}`,
	dominate: (n, t) => `Dominate ${amount(n, t)}`,
	extinguish: (n) => `Put out ${amount(n, w("burning teammate"))}`,
	finish_job: (n) => `Finish ${amount(n, w("contract"))}`,
	headshot_damage: (n, t) =>
		`Deal ${formatNumber(n)} headshot damage to ${t.many}`,
	heal: (n) => `Heal ${formatNumber(n)} health`,
	ignite: (n, t) => `Set ${amount(n, t)} on fire`,
	kill: (n, t) => `Kill ${amount(n, t)}`,
	kill_airborne: (n, t) => `Kill ${amount(n, t)} in mid-air`,
	kill_capper: (n, t) => `Kill ${amount(n, t)} on the objective`,
	kill_crit: (n, t) => `Kill ${amount(n, t)} with critical hits`,
	kill_minicrit: (n, t) => `Kill ${amount(n, t)} with mini-crits`,
	kill_sentry: (n, t) => `Kill ${amount(n, t)} with a sentry gun`,
	outlive: (n, t) => `Outlive ${amount(n, t)}`,
	play_round: (n) => `Play ${amount(n, w("round"))}`,
	play_time: (n) => `Play for ${amount(n, w("minute"))}`,
	push_payload: (n) => `Push the cart ${amount(n, w("unit"))}`,
	win_round: (n) => `Win ${amount(n, w("round"))}`,
	win_trivia: (n) =>
		`Answer ${amount(n, w("quiz question"))} right in team contracts`,
};

const COMPLETE_QUESTS =
	/^Complete Quests(?:: ([\d,]+) (?:quest|daily contract)s?)?$/u;

/**
 * Texts stored before quests, challenges and jobs all became contracts (#62),
 * and what they read now. Whole texts only: "it's your job to defend it" and
 * anything staff write later stay as they are.
 */
const STORED_TEXTS: ReadonlyMap<string, string> = new Map([
	["Weekly Challenges", "Weekly Contracts"],
	["New challenges drop every week", "New contracts drop every week"],
	["24 Hour Challenges", "24 Hour Contracts"],
	[
		"Complete one challenge before time runs out",
		"Complete one contract before time runs out",
	],
	[
		"Top secret, special challenges. But what are they?",
		"Top secret, special contracts. But what are they?",
	],
	[
		"Tour challenges for Tour of Destruction.",
		"Tour contracts for Tour of Destruction.",
	],
	[
		"Bonus challenges for Tour of Destruction.",
		"Bonus contracts for Tour of Destruction.",
	],
	[
		"Bonus challenges for Mann Co. World Tour",
		"Bonus contracts for Mann Co. World Tour",
	],
	[
		"Welcome to the first ever challenge-driven trial event!",
		"Welcome to the first ever contract-driven trial event!",
	],
	[
		"A new way to earn XP and gems every week for completing challenges",
		"A new way to earn XP and gems every week for completing contracts",
	],
	[
		"Pick up a job from the job market and finish the objectives on time",
		"Pick up a contract from the market and finish the objectives on time",
	],
	[
		"You only have 24 hours to complete this challenge.",
		"You only have 24 hours to complete this contract.",
	],
	[
		"If you somehow beat wrath of the robotic lamb, your final challenge awaits.",
		"If you somehow beat wrath of the robotic lamb, your final contract awaits.",
	],
	[
		"Finish all five challenges before the Smissmas season ends to get 1 year of Titan Plus.",
		"Finish all five goals before the Smissmas season ends to get 1 year of Titan+.",
	],
	[
		"WELCOME TO THE TUTORIAL LEVEL\r\nComplete all of the objectives for this job\r\nto earn your rewards, hippy!",
		"WELCOME TO THE TUTORIAL LEVEL\r\nComplete all of the objectives for this contract\r\nto earn your rewards, hippy!",
	],
	[
		"The job nobody has finished in ten years. Two months, no shortcuts.",
		"The contract nobody has finished in ten years. Two months, no shortcuts.",
	],
	[
		"The oldest job on the board. Many took it. Nobody came back with it done.",
		"The oldest contract on the board. Many took it. Nobody came back with it done.",
	],
	["Finish Jobs", "Finish contracts"],
	["Finish Jobs from Saxton Hale", "Finish contracts from Saxton Hale"],
]);

/**
 * A stored contract or campaign text in today's words: "Complete Quests: 3
 * quests" reads "Complete 3 daily contracts". Only texts from before the
 * rename change, so names players and staff write stay. A map file in the text
 * reads as the map's name.
 */
export const contractWords = (text: string): string =>
	STORED_TEXTS.get(text) ??
	plainMaps(
		text.replace(COMPLETE_QUESTS, (_all, count?: string) =>
			count
				? `Complete ${count} daily contract${count === "1" ? "" : "s"}`
				: "Complete daily contracts"
		)
	);

export const className = (c: TfClassName): string =>
	c.charAt(0).toUpperCase() + c.slice(1);

const CLASS_PLURALS: Partial<Record<TfClassName, string>> = {
	demoman: "Demomen",
	heavy: "Heavies",
	spy: "Spies",
};
const classPlural = (c: TfClassName): string =>
	CLASS_PLURALS[c] ?? `${className(c)}s`;

const orList = (items: string[]): string =>
	items.length <= 1
		? (items[0] ?? "")
		: `${items.slice(0, -1).join(", ")} or ${items.at(-1)}`;

function targetWords(target: LawTargetFilter | undefined): Words {
	const giant = target?.giant ? "giant " : "";
	const robot = giant + (target?.kind === "robot" ? "robot " : "");
	if (target?.classes?.length) {
		return {
			many: robot + orList(target.classes.map(classPlural)),
			one: robot + orList(target.classes.map(className)),
		};
	}
	if (target?.kind === "robot" || target?.giant) {
		return w(`${giant}robot`);
	}
	if (target?.sameTeam) {
		return w("teammate");
	}
	if (target?.kind === "human") {
		return w("real player");
	}
	return w("enemy", "enemies");
}

const WEAPONS: Record<string, string> = {
	bat: "Bat",
	flamethrower: "Flame Thrower",
	grenadelauncher: "Grenade Launcher",
	knife: "Knife",
	medigun: "Medi Gun",
	minigun: "Minigun",
	pipebomblauncher: "Stickybomb Launcher",
	rocketlauncher: "Rocket Launcher",
	scattergun: "Scattergun",
	sentry_revenge: "Frontier Justice",
	shotgun: "Shotgun",
	shotgun_hwg: "Shotgun",
	shotgun_primary: "Shotgun",
	shotgun_pyro: "Shotgun",
	shotgun_soldier: "Shotgun",
	shovel: "Shovel",
	sniperrifle: "Sniper Rifle",
	wrench: "Wrench",
};

/** `tf_weapon_rocketlauncher` → "Rocket Launcher". Unknown names stay as is. */
export function weaponName(weaponClass: string): string {
	const key = weaponClass.toLowerCase().replace("tf_weapon_", "");
	return WEAPONS[key] ?? key.replaceAll("_", " ");
}

function actorWords(rule: LawRule): string {
	const self = rule.filter?.self;
	const parts: string[] = [];
	if (self?.classes?.length) {
		parts.push(`as ${orList(self.classes.map(className))}`);
	}
	if (self?.weaponClasses?.any?.length) {
		parts.push(`with the ${orList(self.weaponClasses.any.map(weaponName))}`);
	}
	return parts.length > 0 ? ` ${parts.join(" ")}` : "";
}

export interface RuleWords {
	/** The classes the player has to play, for the class marks. */
	classes: TfClassName[];
	/** Every parameter in words, for "How this is counted". */
	counted: string[];
	/** The limits the sentence does not carry (maps, modes, streaks). */
	notes: string[];
	sentence: string;
}

/** The sentence with who counts as an enemy, and that in words (#1607). */
function whoCounts(
	{ filter, module }: LawRule,
	text: string
): Pick<RuleWords, "counted" | "sentence"> {
	const rule = filter ?? {};
	const bots = botRule({ filter: rule, module, text });
	const sentence = bots ? withBotNote(text, bots, module) : text;
	if (isPlayersOnly(rule)) {
		const modes = orList([...ROBOT_MODES]);
		return {
			counted: [`Bots don't count, and nothing counts in ${modes}.`],
			sentence,
		};
	}
	if (!bots) {
		return { counted: [], sentence };
	}
	return {
		counted: [bots === "any" ? "Bots count too." : "Bots don't count."],
		sentence,
	};
}

/** The objective of a rule with this goal, in words. */
export function describeRule(rule: LawRule, goal: number): RuleWords {
	const phrase: Phrase | undefined = Object.hasOwn(PHRASES, rule.module)
		? PHRASES[rule.module]
		: undefined;
	const target = targetWords(rule.filter?.target);
	const unit = rule.moduleClass === "amount" ? w("point") : w("time");
	const text = phrase
		? phrase(goal, target) + actorWords(rule)
		: `${rule.moduleDescription || rule.module}${actorWords(rule)}: ${amount(goal, unit)}`;
	const who = whoCounts(rule, text);
	const notes = ruleNotes(rule.filter && withoutRobotModes(rule.filter));
	// It counts in these modes alone, so a rule that names none says which.
	if (rule.module === "outlive" && !rule.filter?.gamemodes?.any?.length) {
		notes.push(`Modes without respawns: ${LAST_LIFE_MODES.join(", ")}`);
	}
	const self = rule.filter?.self;
	const counted = [
		rule.moduleClass === "amount"
			? "Adds the size of each event (damage, healing, distance)."
			: "Adds 1 each time it happens.",
	];
	if (self?.classes?.length) {
		counted.push(`You play ${orList(self.classes.map(className))}.`);
	}
	if (self?.weaponClasses?.any?.length) {
		counted.push(
			`Your active weapon is the ${orList(self.weaponClasses.any.map(weaponName))}.`
		);
	}
	if (phrase && rule.filter?.target) {
		counted.push(
			`The target is ${target.one === "enemy" ? "an" : "a"} ${target.one}.`
		);
	}
	counted.push(...who.counted);
	for (const note of notes) {
		counted.push(`${note}.`);
	}
	return {
		classes: self?.classes ?? [],
		counted,
		notes,
		sentence: who.sentence,
	};
}

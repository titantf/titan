// Plain words for a Titan Law rule. A quest (and a contract task) is stored
// as a module code plus parameters; this writes the objective a player reads
// from that data, so a new quest needs no hand-written text and the text can
// never say something else than the rule counts. Goals stay exact
// ("Deal 12,345 damage"): a player needs the real target, not "12.3K".
import { formatNumberFull as formatNumber } from "@/lib/format";

import { ruleNotes } from "./law-notes";
import type { LawRule, LawTargetFilter, TfClassName } from "./types";

interface Words {
	many: string;
	one: string;
}

type Phrase = (n: number, target: Words) => string;

const amount = (n: number, words: Words) =>
	`${formatNumber(n)} ${n === 1 ? words.one : words.many}`;
const w = (one: string, many = `${one}s`): Words => ({ many, one });

/** Sentences for the common modules. Any other module uses its description. */
const PHRASES: Record<string, Phrase> = {
	assist: (n) => `Assist in ${amount(n, w("kill"))}`,
	capture_block: (n) => `Block ${amount(n, w("capture"))}`,
	capture_flag: (n) => `Capture the intelligence ${amount(n, w("time"))}`,
	capture_point: (n) => `Capture ${amount(n, w("control point"))}`,
	complete_quest: (n) => `Complete ${amount(n, w("quest"))}`,
	damage: (n, t) => `Deal ${formatNumber(n)} damage to ${t.many}`,
	damage_tank: (n) => `Deal ${formatNumber(n)} damage to tanks`,
	defeat_boss: (n) => `Defeat ${amount(n, w("boss", "bosses"))}`,
	deflect: (n) => `Reflect ${amount(n, w("projectile"))}`,
	deploy_ubercharge: (n) => `Use ${amount(n, w("ÜberCharge"))}`,
	destroy_building: (n) => `Destroy ${amount(n, w("building"))}`,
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
	play_round: (n) => `Play ${amount(n, w("round"))}`,
	push_payload: (n) => `Push the cart ${amount(n, w("unit"))}`,
};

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
	const robot = target?.kind === "robot" ? "robot " : "";
	if (target?.classes?.length) {
		return {
			many: robot + orList(target.classes.map(classPlural)),
			one: robot + orList(target.classes.map(className)),
		};
	}
	if (target?.kind === "robot") {
		return w("robot");
	}
	if (target?.sameTeam) {
		return w("teammate");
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

/** The objective of a rule with this goal, in words. */
export function describeRule(rule: LawRule, goal: number): RuleWords {
	const phrase: Phrase | undefined = Object.hasOwn(PHRASES, rule.module)
		? PHRASES[rule.module]
		: undefined;
	const target = targetWords(rule.filter?.target);
	const unit = rule.moduleClass === "amount" ? w("point") : w("time");
	const sentence = phrase
		? phrase(goal, target) + actorWords(rule)
		: `${rule.moduleDescription || rule.module}${actorWords(rule)}: ${amount(goal, unit)}`;
	const notes = ruleNotes(rule.filter);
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
	for (const note of notes) {
		counted.push(`${note}.`);
	}
	return { classes: self?.classes ?? [], counted, notes, sentence };
}

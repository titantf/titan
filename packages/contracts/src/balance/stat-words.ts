// What the stats of a weapon do, in TF2's words and with its good and bad
// (#1785, #1818): "+50% damage bonus" in blue, not "damage bonus 1.5". For the
// balance lists and the Mission Maker. What TF2 hides has the words of the
// attribute catalogue; this adds what the lists need on top of both.
// The catalogue is large: a page's client part loads this lazily.
import type { ItemStat } from "../item-details";
import {
	type AttributeInfo,
	attributeInfo,
	attributeSays,
} from "../mvm/catalog/attributes";
import { sortedStats } from "../stats/item-stats";
import { hiddenTone, namedStat } from "../stats/named-stats";
import { type AttributeDiff, diffText, isChanged } from "./changes";
import { BAN, type BalanceAttribute, LINE_TEXT } from "./lists";

/** Its number picks a mode of the game: what it does says more than "2". */
const MODE =
	/^(?:Counter type|Crits unless target|Fires projectile type|Medigun charge type|Sound effect number|Weapon mode) /;
const MINUS = /-(?=\d)/g;
/** TF2 writes "-10%" with a hyphen; the catalogue's words have a real minus. */
const LEADING_HYPHEN = /^-(?=\d)/;
const SPACES = /\s+/g;

/** Values that mean something else than their attribute says. */
const VALUES: Readonly<Record<string, Readonly<Record<number, string>>>> = {
	"crit does no damage": { 0: "Critical hits deal damage" },
	"drop health pack on kill": { 0: "Kills leave no small medkit behind" },
	"jarate duration": { 0: "No Jarate on hit" },
	"kill eater score type": { 0: "Strange: it counts your kills" },
	mod_disguise_consumes_cloak: { 0: "Disguising uses no cloak" },
	"override projectile type": {
		1: "Fires bullets",
		2: "Fires rockets",
		23: "Fires healing bolts",
	},
	"provide on active": { 0: "Bonuses also count while it is not held" },
	"tickle enemies wielding same weapon": {
		0: "Does not make enemies laugh",
	},
};

const NUMBER = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const BIG_NUMBER = /(?<![\d.,])\d{4,}(?![\d.])/g;

const grouped = (text: string) =>
	text.replace(BIG_NUMBER, (digits) => NUMBER.format(Number(digits)));

/** From this many times on, "3,000× damage" reads better than "+299900%". */
const MANY_TIMES = 10;
/** Below this a percentage rounds to "−100%". */
const HARDLY = 0.005;

/** From one value to another, and what happens in play there. */
type InPlay = readonly [
	from: number,
	to: number,
	says: string,
	/** Where the game's own good or bad does not fit such a value. */
	tone?: ItemStat["tone"],
];

const NONE = Number.NEGATIVE_INFINITY;
const ALL = Number.POSITIVE_INFINITY;
const INSTANT_RELOAD: readonly InPlay[] = [[NONE, 0, "Reloads instantly"]];
const NO_DELAY: readonly InPlay[] = [[NONE, 0, "No delay between shots"]];

/**
 * Extreme values, as what a player sees (#1870): a push of −999999 is "Slams
 * enemies into the ground on hit". `#` is the value without its sign.
 */
const IN_PLAY: Readonly<Record<string, readonly InPlay[]>> = {
	"active health degen": [[NONE, -50, "Lose # health every second"]],
	"apply look velocity on damage": [
		[NONE, -500, "Pulls enemies towards you on hit"],
		[1000, ALL, "Throws enemies far away on hit"],
	],
	"apply z velocity on damage": [
		[NONE, -1000, "Slams enemies into the ground on hit"],
		[1000, ALL, "Launches enemies high into the air on hit"],
	],
	"bleeding duration": [[600, ALL, "Enemies bleed until they die or heal"]],
	"blast radius increased": [
		[200, ALL, "Explosions reach across the whole map"],
	],
	"cloak consume rate decreased": [[0, 0.01, "Cloak hardly ever runs out"]],
	"damage force reduction": [[NONE, 0, "Damage does not push you"]],
	"damage penalty": [[NONE, 0, "Deals no damage"]],
	"deploy time decreased": [[NONE, 0, "Ready the moment you switch to it"]],
	"dmg penalty while half alive": [
		[1.01, ALL, "#× damage above half health", "good"],
	],
	"effect bar recharge rate increased": [[NONE, 0.001, "Recharges instantly"]],
	"faster reload rate": INSTANT_RELOAD,
	"fire rate bonus": NO_DELAY,
	"fire rate bonus hidden": NO_DELAY,
	"fire rate bonus with reduced health": [
		[NONE, 0, "No delay between shots at low health"],
	],
	"fire rate penalty": [[100, ALL, "One shot, then a very long wait"]],
	"health drain": [[NONE, -200, "Lose # health every second"]],
	"hidden maxhealth non buffed": [[NONE, -1000, "−# max health"]],
	"jarate duration": [[600, ALL, "Jarate on hit that almost never dries"]],
	"max health additive penalty": [[NONE, -1000, "−# max health"]],
	"maxammo primary increased": [[100, ALL, "Almost endless primary ammo"]],
	"maxammo secondary increased": [[100, ALL, "Almost endless secondary ammo"]],
	"melee range multiplier": [[500, ALL, "Melee hits reach across the map"]],
	"minigun spinup time decreased": [[NONE, 0, "Spins up instantly"]],
	"minigun spinup time increased": [[100, ALL, "Almost never spins up"]],
	"mult airblast refire time": [[NONE, 0, "No delay between airblasts"]],
	"mult cloak rate": [[NONE, 0, "Cloaks instantly", "good"]],
	"mult decloak rate": [[NONE, 0, "Decloaks instantly"]],
	"overheal decay bonus": [[10, ALL, "Overheal almost never fades", "good"]],
	"reload time decreased": INSTANT_RELOAD,
	"reload time increased hidden": INSTANT_RELOAD,
	"single wep deploy time decreased": [
		[NONE, 0, "Ready the moment you switch to it"],
	],
	"sticky arm time bonus": [[NONE, -0.8, "Stickybombs arm instantly"]],
	"weapon spread bonus": [[NONE, 0, "Shots fly perfectly straight"]],
};

const DAMAGE_TAKEN =
	/^dmg taken (?:from (blast|bullets|crit|fire) )?(?:increased|reduced)$/;
const DAMAGE_FROM: Readonly<Record<string, string>> = {
	blast: "explosions",
	bullets: "bullets",
	crit: "critical hits",
	fire: "fire",
};

function damageTaken(name: string, n: number): string | null {
	const match = DAMAGE_TAKEN.exec(name);
	if (!match) {
		return null;
	}
	const from = DAMAGE_FROM[match[1] ?? ""];
	if (n <= 0) {
		return from ? `Immune to ${from}` : "Takes no damage";
	}
	return n >= MANY_TIMES
		? `Takes ${NUMBER.format(n)}× damage${from ? ` from ${from}` : ""}`
		: null;
}

interface Played {
	text: string;
	tone?: ItemStat["tone"];
}

/** What an extreme value does in play; null for a normal one. */
function inPlay(
	{ name, value }: BalanceAttribute,
	info: AttributeInfo | null
): Played | null {
	const n = Number(value);
	if (value.trim() === "" || Number.isNaN(n)) {
		return null;
	}
	const key = name.trim().toLowerCase();
	const own = IN_PLAY[key]?.find(([from, to]) => n >= from && n <= to);
	if (own) {
		const [, , says, tone] = own;
		return { text: says.replace("#", NUMBER.format(Math.abs(n))), tone };
	}
	const text = damageTaken(key, n) ?? manyOrNone(n, info);
	return text ? { text } : null;
}

/** "3,000× damage", "No damage to players", for what counts in percent. */
function manyOrNone(n: number, info: AttributeInfo | null): string | null {
	if (!(info?.kind === "times" && info.says.startsWith("% "))) {
		return null;
	}
	const what = info.says.slice(2);
	if (n <= 0) {
		return `No ${what}`;
	}
	if (n < HARDLY) {
		return `Almost no ${what}`;
	}
	return n >= MANY_TIMES ? `${NUMBER.format(n)}× ${what}` : null;
}

/** It does something or it does not; its number says no more. */
const isSwitch = ({ kind, says }: AttributeInfo) =>
	kind === "switch" || says === "" || MODE.test(says);

/** The value inside what the words can say: a time never goes below none. */
function inRange({ kind, says }: AttributeInfo, value: string): string {
	const n = Number(value);
	if (kind === "times") {
		return String(Math.max(n, 0));
	}
	return kind === "share" && says.includes("chance")
		? String(Math.min(n, 1))
		: value;
}

/** A stat in the catalogue's words: "+50% damage", "You cannot be set on fire". */
function catalogWords({ name, value }: BalanceAttribute): string {
	const info = attributeInfo(name);
	if (!info) {
		return `${name}: ${value}`;
	}
	const n = Number(value);
	const own = VALUES[info.name.toLowerCase()]?.[n];
	if (own) {
		return own;
	}
	if (isSwitch(info)) {
		return n === 0 ? `Off: ${info.means}` : info.means;
	}
	if (info.kind === "times" && n === 1) {
		return info.says.startsWith("% ")
			? `Normal ${info.says.slice(2)}`
			: `Normal: ${info.means}`;
	}
	return attributeSays(info, inRange(info, value)).replace(MINUS, "−");
}

/** Numbers that only pick a step or a mode, so TF2's sentence says enough. */
const PICKS = /\b(?:level|levels|tier|condition)\b/;
const DIGIT = /\d/;

/** Whether the catalogue counts what TF2 only names: "10 extra air jumps". */
function saysMore(info: AttributeInfo, text: string): boolean {
	return (
		info.kind === "number" &&
		info.says.includes("#") &&
		!(isSwitch(info) || PICKS.test(info.says) || DIGIT.test(text))
	);
}

/** The value of an attribute that leaves the game as it is. */
const normalOf = (info: AttributeInfo | null) =>
	info?.kind === "times" ? 1 : 0;

/**
 * One stat as TF2 writes it, and whether it is good. A ban is "Banned", a
 * subtitle its text in one row; both are neutral.
 */
export function statLine(attribute: BalanceAttribute): ItemStat {
	const { name, value } = attribute;
	if (name === BAN.name) {
		return { text: "Banned", tone: "plain" };
	}
	if (name === LINE_TEXT) {
		return { text: value.replaceAll(SPACES, " "), tone: "plain" };
	}
	const info = attributeInfo(name);
	const shown = namedStat(name, value);
	const tone = shown?.tone ?? hiddenTone(name, Number(value), normalOf(info));
	const played = inPlay(attribute, info);
	if (played) {
		return { text: played.text, tone: played.tone ?? tone };
	}
	return {
		text: grouped(
			shown && !(info && saysMore(info, shown.text))
				? shown.text.replace(LEADING_HYPHEN, "−")
				: catalogWords(attribute)
		),
		tone,
	};
}

/** Its words alone, for a search or a sentence. */
export const statWords = (attribute: BalanceAttribute): string =>
	statLine(attribute).text;

/** Every stat of a weapon once: good, then bad, then neutral. */
export const statLines = (attributes: readonly BalanceAttribute[]) =>
	sortedStats(attributes.map(statLine));

export interface StatChange {
	/** null: the weapon does not have it any more. */
	after: ItemStat | null;
	/** null: the weapon did not have it. */
	before: ItemStat | null;
	/** What the stat is about, which way it goes left out: "Projectile speed". */
	label: string;
	name: string;
}

/** One value beside its label: "On", or what it does. */
function besideLabel(attribute: BalanceAttribute): ItemStat {
	const info = attributeInfo(attribute.name);
	const line = statLine(attribute);
	if (!info) {
		return { ...line, text: attribute.value };
	}
	return isSwitch(info) && !VALUES[info.name.toLowerCase()]
		? { ...line, text: onOff(attribute.value) }
		: line;
}

/**
 * "8× damage" beside "11× damage": once one side of a change counts in times,
 * a plain percentage on the other side would hide which is more. Null where
 * the value has words of its own.
 */
function timesLike(name: string, value: string, other: string): string | null {
	const info = attributeInfo(name);
	const n = Number(value);
	if (
		!(n > 0) ||
		n === 1 ||
		inPlay({ name, value }, info) ||
		inPlay({ name, value: other }, info)?.text !==
			manyOrNone(Number(other), info) ||
		Number(other) < MANY_TIMES
	) {
		return null;
	}
	return info ? `${NUMBER.format(n)}× ${info.says.slice(2)}` : null;
}

/**
 * What a change is about. The catalogue says what a stat is for, and with that
 * a way it goes ("shots fly faster"): wrong above a change that makes them
 * slower. What counts in percent has its plain name, so that one is used.
 */
function changeLabel(name: string): string {
	const info = attributeInfo(name);
	if (!(info?.kind === "times" && info.says.startsWith("% "))) {
		return info?.means ?? name;
	}
	const what = info.says.slice(2);
	return what.charAt(0).toUpperCase() + what.slice(1);
}

const onOff = (value: string) => (Number(value) === 0 ? "Off" : "On");

/** Old and new of a stat in words, with the game's numbers when the words of both are the same. */
export function statChange(diff: AttributeDiff): StatChange {
	const { after, before, name } = diff;
	const words = (value: string | null, other: string | null) => {
		if (value === null) {
			return null;
		}
		const line = besideLabel({ name, value });
		const times = other === null ? null : timesLike(name, value, other);
		return times ? { ...line, text: times } : line;
	};
	const was = words(before, after);
	const next = words(after, before);
	const isAlike = was !== null && was.text === next?.text && isChanged(diff);
	const exact = (stat: ItemStat | null, value: string | null) =>
		stat && isAlike ? { ...stat, text: `${stat.text} (${value})` } : stat;
	return {
		after: exact(next, after),
		before: exact(was, before),
		label: changeLabel(name),
		name,
	};
}

/** The change in one line: "Damage: +50% damage bonus to +100% damage bonus". */
export function changeLine(diff: AttributeDiff): string {
	if (diff.name === BAN.name || diff.name === LINE_TEXT) {
		return diffText(diff);
	}
	const { after, before, label } = statChange(diff);
	if (after === null) {
		return `${label}: removed`;
	}
	return before === null
		? `${label}: ${after.text}`
		: `${label}: ${before.text} to ${after.text}`;
}

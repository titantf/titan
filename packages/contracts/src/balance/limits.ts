// How far a balance change may go (#1706), so that no vote and no typing
// mistake can take a server down. An attribute may be set as far as the list
// has it today on some weapon, or within the plain range of its kind; the ones
// that make a server slow or crash (a shot every tick, projectiles that stay,
// negative health) are held tighter. A value a weapon has already may stay.
// Loads the attribute catalogue: import it lazily on a page.
import { type AttributeInfo, attributeInfo } from "../mvm/catalog/attributes";
import { MISSION_ATTRIBUTES } from "../mvm/mission-attributes";
import { exactNumber } from "../number-format";
import { balanceBase } from "./base";
import { lineProblems } from "./line-text";
import {
	BALANCE_ATTRIBUTES_MAX,
	BALANCE_VALUE_MAX,
	BAN,
	type BalanceAttribute,
	type BalanceListId,
	isBanList,
	isTextList,
} from "./lists";

export interface BalanceLimit {
	max: number;
	min: number;
	/** Only these values: numbers that name a sound, an effect or a projectile. */
	only?: readonly number[];
}

/** Held tighter than the list has them today. Lower case. */
const TIGHT: Record<string, Partial<BalanceLimit>> = {
	// Every projectile of a player is an entity, and a server has 2,048.
	"fuse bonus": { max: 5 },
	"max pipebombs increased": { max: 30 },
	// Slower than this and rockets hang in the air until they pile up.
	"projectile speed decreased": { min: 0.1 },
	"projectile speed increased": { max: 10, min: 0.1 },
	"projectile speed increased hidden": { max: 10, min: 0.1 },
	// Ten times as fast; below that a weapon fires every tick.
	"fire rate bonus": { min: 0.1 },
	"fire rate bonus hidden": { min: 0.1 },
	"fire rate bonus with reduced health": { min: 0.1 },
	"mult airblast refire time": { min: 0.1 },
	"rocketjump attackrate bonus": { min: 0.1 },
	// More than a class has, and its player dies at every spawn.
	"hidden maxhealth non buffed": { min: -100 },
	"max health additive penalty": { min: -100 },
};

/** The value picks a sound, an effect or a projectile: only the ones in use. */
const CHOICES = new Set([
	"attach particle effect static",
	"kill eater score type",
	"killstreak effect",
	"killstreak idleeffect",
	"override projectile type",
	"sapper voice pak",
	"set bonus: special dsp",
	"set damagetype ignite",
]);

/** Stock attributes that break the weapon, or only change how it looks. */
const NEVER = new Set([
	"is australium item",
	"is_festivized",
	"is_passive_weapon",
	"killstreak tier",
	"no_attack",
	"no_duck",
	"no_jump",
	"turn to gold",
]);

const PLAIN: Partial<Record<AttributeInfo["kind"], BalanceLimit>> = {
	share: { max: 1, min: 0 },
	switch: { max: 1, min: 0 },
	times: { max: 10, min: 0.1 },
};

const used = new Map<BalanceListId, Map<string, number[]>>();

/** Every value the file gives an attribute, by its name in lower case. */
function usedValues(list: BalanceListId): Map<string, number[]> {
	const known = used.get(list);
	if (known) {
		return known;
	}
	const values = new Map<string, number[]>();
	for (const weapon of balanceBase(list)) {
		for (const { name, value } of weapon.attributes) {
			const key = name.toLowerCase();
			values.set(key, [...(values.get(key) ?? []), Number(value)]);
		}
	}
	used.set(list, values);
	return values;
}

/** The range every stock weapon attribute of this kind may use. */
function plainLimit(info: AttributeInfo | null): BalanceLimit | null {
	const key = info?.name.toLowerCase() ?? "";
	if (
		!info ||
		info.rafmod ||
		NEVER.has(key) ||
		key.startsWith("spell: ") ||
		!MISSION_ATTRIBUTES.has(key)
	) {
		return null;
	}
	const { max, min } = info;
	return info.kind === "number" && min !== undefined && max !== undefined
		? { max, min }
		: (PLAIN[info.kind] ?? null);
}

/** How far the attribute may go in this list; null: it cannot be added. */
export function balanceLimit(
	list: BalanceListId,
	name: string
): BalanceLimit | null {
	const key = name.trim().toLowerCase();
	if (isTextList(list)) {
		return null;
	}
	if (isBanList(list)) {
		return key === BAN.name ? { max: 1, min: 1, only: [1] } : null;
	}
	const info = attributeInfo(key);
	const values = usedValues(list).get(key);
	const plain = plainLimit(info);
	if (!values) {
		return plain;
	}
	if (CHOICES.has(key)) {
		const only = [...new Set(values)].sort((a, b) => a - b);
		return { max: Math.max(...only), min: Math.min(...only), only };
	}
	const times = info?.kind === "times";
	const range = [
		...values,
		times ? 1 : 0,
		...(plain ? [plain.min, plain.max] : []),
	];
	const tight = TIGHT[key];
	return {
		max: Math.min(Math.max(...range), tight?.max ?? Number.POSITIVE_INFINITY),
		// A factor below zero does nothing a zero does not.
		min: Math.max(
			Math.min(...range),
			tight?.min ?? (times ? 0 : Number.NEGATIVE_INFINITY)
		),
	};
}

/** The name as the list, else the game, writes it. */
export function attributeSpelling(list: BalanceListId, name: string): string {
	const key = name.trim().toLowerCase();
	for (const weapon of balanceBase(list)) {
		const own = weapon.attributes.find((row) => row.name.toLowerCase() === key);
		if (own) {
			return own.name;
		}
	}
	return attributeInfo(key)?.name ?? name.trim();
}

/** Names the list may use: the file's own spelling first. */
export function balanceAttributeNames(
	list: BalanceListId,
	catalog: readonly AttributeInfo[]
): string[] {
	const own = new Map<string, string>();
	for (const weapon of balanceBase(list)) {
		for (const { name } of weapon.attributes) {
			own.set(name.toLowerCase(), name);
		}
	}
	const others = catalog.filter(
		({ name }) => !own.has(name.toLowerCase()) && balanceLimit(list, name)
	);
	return [...own.values(), ...others.map(({ name }) => name)];
}

const NUMBER = /^-?\d{1,7}(?:\.\d{1,5})?$/u;

const plainText = (n: number) => String(n).replace("-", "−");

/** What is wrong with one attribute; null when it may be set. */
export function attributeProblem(
	list: BalanceListId,
	{ name, value }: BalanceAttribute,
	/** What the weapon has now: that may stay as it is. */
	current: readonly BalanceAttribute[]
): string | null {
	if (!NUMBER.test(value) || value.length > BALANCE_VALUE_MAX) {
		return `"${name}" needs a number of at most ${BALANCE_VALUE_MAX} characters`;
	}
	const key = name.toLowerCase();
	const has = current.find((row) => row.name.toLowerCase() === key);
	const n = Number(value);
	if (has && Number(has.value) === n) {
		return null;
	}
	const limit = balanceLimit(list, name);
	if (!limit) {
		return `"${name}" cannot be used here`;
	}
	if (limit.only && !limit.only.includes(n)) {
		return `"${name}" can be ${limit.only.map(plainText).join(", ")}`;
	}
	return n < limit.min || n > limit.max
		? `"${name}" can go from ${exactNumber(limit.min)} to ${exactNumber(limit.max)}`
		: null;
}

/** Everything wrong with a weapon's new attributes; empty when it may be set. */
export function balanceProblems(
	list: BalanceListId,
	attributes: readonly BalanceAttribute[],
	current: readonly BalanceAttribute[]
): string[] {
	if (isTextList(list)) {
		return lineProblems(attributes);
	}
	const problems = attributes.flatMap(
		(attribute) => attributeProblem(list, attribute, current) ?? []
	);
	const seen = new Set<string>();
	for (const { name } of attributes) {
		if (seen.has(name.toLowerCase())) {
			problems.push(`"${name}" is there twice`);
		}
		seen.add(name.toLowerCase());
	}
	if (attributes.length > BALANCE_ATTRIBUTES_MAX) {
		problems.push(`A weapon has at most ${BALANCE_ATTRIBUTES_MAX} attributes`);
	}
	return problems;
}

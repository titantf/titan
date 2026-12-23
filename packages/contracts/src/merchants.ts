/**
 * The merc merchants: the Quartermaster (Supply Store), the Broker
 * (Marketplace), the Handler (Contracts) and the Vaultkeeper (Bank, #1522).
 * merchants.json holds their ids, names, classes, looks and lines for the site
 * (#976) and the game's CBaseNPC merchants (#340), which read the JSON as is.
 * The Handler has a file of his own, merchant-handler.json: he talks on every
 * contracts page (#1602), so he has the most lines.
 *
 * Lines are keyed by trigger:
 * - `greeting`: the first line of the day.
 * - `onScreen.<event>`: a line about live page data. `{name}` placeholders
 *   are filled from the event's values; MERCHANT_EVENTS lists each event and
 *   the placeholders it may use.
 * - `secret`: rare lines, said now and then instead of the usual one.
 * - `interaction.click` / `.hover`: a reaction to a click or a hover (in game:
 *   +use and looking at him).
 * - `interaction.hidden` / `.hiddenUndo`: the easter egg turning on and off
 *   (his `look.egg`).
 *
 * Kept free of zod (zod-free.test.ts): the site loads it in a client chunk.
 */
import handler from "./merchant-handler.json";
import {
	gameLineLength,
	MERCHANT_EVENT_INFO,
	MERCHANT_GAME_LINE_MAX,
	MERCHANT_IDS,
	MERCHANT_INTERACTIONS,
	MERCHANT_LINE_MAX,
	MERCHANT_PAGES,
	MERCHANT_SLOTS,
	MERCHANT_TEAMS,
	type Merchant,
	type MerchantFile,
	type MerchantId,
	placeholdersOf,
} from "./merchant-rules";
import data from "./merchants.json";
import type { TfClass } from "./tf2-creations/common";

export * from "./merchant-rules";

/**
 * Not allowed in any line: newlines, tabs and control characters, markup or
 * colour tags, emoji (the TF2 font has none) and long dashes.
 */
const NOT_PLAIN_RE = /[\p{Cc}<>\u2013\u2014]|\p{Extended_Pictographic}/u;

/** A stock TF2 voice soundscript of the merchant's class, e.g. Engineer.Thanks01. */
const SOUNDSCRIPT_RE = /^([A-Z][a-z]+)\.[A-Za-z0-9_]+$/;

const CLASSES = [
	"scout",
	"soldier",
	"pyro",
	"demoman",
	"heavy",
	"engineer",
	"medic",
	"sniper",
	"spy",
] as const satisfies readonly TfClass[];

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isOneOf<T extends string>(
	list: readonly T[],
	value: unknown
): value is T {
	return (
		typeof value === "string" && (list as readonly string[]).includes(value)
	);
}

function checkLine(
	where: string,
	line: string,
	allowed: readonly string[],
	inGame: boolean
): string[] {
	const problems: string[] = [];
	if (line.length > MERCHANT_LINE_MAX) {
		problems.push(`${where}: over ${MERCHANT_LINE_MAX} chars`);
	}
	if (inGame && gameLineLength(line) > MERCHANT_GAME_LINE_MAX) {
		problems.push(
			`${where}: over ${MERCHANT_GAME_LINE_MAX} chars in game once filled`
		);
	}
	if (NOT_PLAIN_RE.test(line)) {
		problems.push(`${where}: not plain text`);
	}
	for (const key of placeholdersOf(line)) {
		if (!allowed.includes(key)) {
			problems.push(`${where}: unknown placeholder {${key}}`);
		}
	}
	return problems;
}

function checkLines(
	where: string,
	value: unknown,
	allowed: readonly string[],
	inGame: boolean
): string[] {
	if (!Array.isArray(value) || value.length === 0) {
		return [`${where}: needs at least one line`];
	}
	const problems: string[] = [];
	for (const [index, line] of value.entries()) {
		if (typeof line !== "string" || line.trim() === "") {
			problems.push(`${where}[${index}]: not a line`);
			continue;
		}
		problems.push(...checkLine(`${where}[${index}]`, line, allowed, inGame));
	}
	return problems;
}

function checkItems(where: string, value: unknown): string[] {
	const ok =
		Array.isArray(value) &&
		value.every((item) => Number.isInteger(item) && item >= 0);
	return ok ? [] : [`${where}: needs item defindexes`];
}

function checkWeapon(where: string, weapon: unknown, items: unknown): string[] {
	if (weapon === undefined) {
		return [];
	}
	const listed = Array.isArray(items) && items.includes(weapon);
	return Number.isInteger(weapon) && listed
		? []
		: [`${where}: should be one of his items`];
}

function checkPaint(where: string, paint: unknown, items: unknown[]): string[] {
	if (paint === undefined) {
		return [];
	}
	if (!isRecord(paint)) {
		return [`${where}: should map item defindexes to paint defindexes`];
	}
	const problems: string[] = [];
	for (const [item, can] of Object.entries(paint)) {
		if (!items.includes(Number(item))) {
			problems.push(`${where}.${item}: not one of his items`);
		}
		if (!(Number.isInteger(can) && (can as number) > 0)) {
			problems.push(`${where}.${item}: not a paint defindex`);
		}
	}
	return problems;
}

function checkEgg(where: string, look: Record<string, unknown>): string[] {
	const { egg } = look;
	if (!isRecord(egg) || Object.keys(egg).length === 0) {
		return [`${where}: must change something`];
	}
	const problems: string[] = [];
	if (egg.held !== undefined && !isOneOf(MERCHANT_SLOTS, egg.held)) {
		problems.push(`${where}.held: not a weapon slot`);
	}
	if (egg.team !== undefined && !isOneOf(MERCHANT_TEAMS, egg.team)) {
		problems.push(`${where}.team: not red or blu`);
	}
	if (egg.items !== undefined) {
		problems.push(...checkItems(`${where}.items`, egg.items));
	}
	problems.push(
		...checkWeapon(`${where}.weapon`, egg.weapon, egg.items ?? look.items)
	);
	return problems;
}

function checkLook(where: string, look: unknown): string[] {
	if (!isRecord(look)) {
		return [`${where}: missing`];
	}
	const problems = checkItems(`${where}.items`, look.items);
	if (!isOneOf(MERCHANT_SLOTS, look.held)) {
		problems.push(`${where}.held: not a weapon slot`);
	}
	if (!isOneOf(MERCHANT_TEAMS, look.team)) {
		problems.push(`${where}.team: not red or blu`);
	}
	problems.push(...checkWeapon(`${where}.weapon`, look.weapon, look.items));
	const egg = isRecord(look.egg) ? look.egg : {};
	const allItems = [
		...(Array.isArray(look.items) ? look.items : []),
		...(Array.isArray(egg.items) ? egg.items : []),
	];
	problems.push(...checkPaint(`${where}.paint`, look.paint, allItems));
	problems.push(...checkEgg(`${where}.egg`, look));
	return problems;
}

function checkMerchantLines(
	where: string,
	id: MerchantId,
	lines: unknown
): string[] {
	if (!isRecord(lines)) {
		return [`${where}: missing`];
	}
	// Greetings, secrets and interactions are said on the site and in game.
	const problems = [
		...checkLines(`${where}.greeting`, lines.greeting, [], true),
		...checkLines(`${where}.secret`, lines.secret, [], true),
	];
	const chance = lines.secretChance;
	if (
		chance !== undefined &&
		!(typeof chance === "number" && chance > 0 && chance <= 1)
	) {
		problems.push(`${where}.secretChance: should be above 0, at most 1`);
	}
	const interaction = isRecord(lines.interaction) ? lines.interaction : {};
	for (const key of MERCHANT_INTERACTIONS) {
		problems.push(
			...checkLines(`${where}.interaction.${key}`, interaction[key], [], true)
		);
	}
	const onScreen = isRecord(lines.onScreen) ? lines.onScreen : {};
	const events = MERCHANT_EVENT_INFO[id];
	for (const [event, info] of Object.entries(events)) {
		problems.push(
			...checkLines(
				`${where}.onScreen.${event}`,
				onScreen[event],
				info.placeholders,
				info.surfaces.includes("game")
			)
		);
	}
	for (const event of Object.keys(onScreen)) {
		if (!Object.hasOwn(events, event)) {
			problems.push(`${where}.onScreen.${event}: unknown event`);
		}
	}
	return problems;
}

function checkSounds(
	where: string,
	id: MerchantId,
	tfClass: unknown,
	sounds: unknown
): string[] {
	if (sounds === undefined) {
		return [];
	}
	if (!isRecord(sounds)) {
		return [`${where}: should map lines to soundscripts`];
	}
	const triggers = new Set<string>([
		"greeting",
		"secret",
		...MERCHANT_INTERACTIONS,
		...Object.keys(MERCHANT_EVENT_INFO[id]),
	]);
	const voice =
		typeof tfClass === "string"
			? tfClass.charAt(0).toUpperCase() + tfClass.slice(1)
			: "";
	const problems: string[] = [];
	for (const [trigger, list] of Object.entries(sounds)) {
		if (!triggers.has(trigger)) {
			problems.push(`${where}.${trigger}: unknown line`);
		}
		if (!Array.isArray(list) || list.length === 0) {
			problems.push(`${where}.${trigger}: needs at least one soundscript`);
			continue;
		}
		for (const [index, name] of list.entries()) {
			const match = typeof name === "string" ? SOUNDSCRIPT_RE.exec(name) : null;
			if (match?.[1] !== voice) {
				problems.push(
					`${where}.${trigger}[${index}]: not the ${voice}'s voice`
				);
			}
		}
	}
	return problems;
}

function checkMerchant(merchant: unknown, index: number): string[] {
	const where = `merchants[${index}]`;
	if (!isRecord(merchant)) {
		return [`${where}: not an object`];
	}
	const { id } = merchant;
	if (!isOneOf(MERCHANT_IDS, id)) {
		return [`${where}.id: unknown merchant`];
	}
	const problems = [
		...checkLook(`${id}.look`, merchant.look),
		...checkMerchantLines(`${id}.lines`, id, merchant.lines),
		...checkSounds(`${id}.sounds`, id, merchant.class, merchant.sounds),
	];
	if (!isOneOf(CLASSES, merchant.class)) {
		problems.push(`${id}.class: not a TF2 class`);
	}
	if (merchant.page !== MERCHANT_PAGES[id]) {
		problems.push(`${id}.page: should be ${MERCHANT_PAGES[id]}`);
	}
	if (typeof merchant.name !== "string" || merchant.name.trim() === "") {
		problems.push(`${id}.name: missing`);
	}
	return problems;
}

/** Everything wrong with a merchants file (empty when it is valid). */
export function checkMerchants(input: unknown): string[] {
	if (!(isRecord(input) && Array.isArray(input.merchants))) {
		return ["merchants: missing"];
	}
	const problems = input.version === 1 ? [] : ["version: should be 1"];
	problems.push(...input.merchants.flatMap(checkMerchant));
	const ids = input.merchants.map((merchant: unknown) =>
		isRecord(merchant) ? merchant.id : undefined
	);
	for (const id of MERCHANT_IDS) {
		const count = ids.filter((candidate) => candidate === id).length;
		if (count !== 1) {
			problems.push(`${id}: listed ${count} times`);
		}
	}
	return problems;
}

/** The merchants file, checked; throws on a broken one. */
export function parseMerchants(input: unknown): MerchantFile {
	const problems = checkMerchants(input);
	if (problems.length > 0) {
		throw new Error(`merchants.json: ${problems.join("; ")}`);
	}
	return input as MerchantFile;
}

/** Both data files as one, in the order of MERCHANT_IDS. */
export const MERCHANT_DATA = {
	...data,
	merchants: MERCHANT_IDS.map((id) =>
		[...data.merchants, handler].find((merchant) => merchant.id === id)
	),
};

export const MERCHANTS: readonly Merchant[] =
	parseMerchants(MERCHANT_DATA).merchants;

export function merchantById(id: MerchantId): Merchant {
	const merchant = MERCHANTS.find((candidate) => candidate.id === id);
	if (!merchant) {
		throw new Error(`no merchant ${id}`);
	}
	return merchant;
}

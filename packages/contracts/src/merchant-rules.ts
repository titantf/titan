/**
 * The ids, events, limits and types of the merc merchants (#976, #340), and
 * the helpers that fill their lines. merchants.ts holds the data file, its
 * checks and the merchants themselves, and re-exports all of this.
 *
 * Kept free of zod (zod-free.test.ts): the site loads it in a client chunk.
 */
import type { TfClass } from "./tf2-creations/common";

export const MERCHANT_IDS = [
	"quartermaster",
	"broker",
	"handler",
	"vaultkeeper",
] as const;
export type MerchantId = (typeof MERCHANT_IDS)[number];

/** The site page each merchant stands on. */
export const MERCHANT_PAGES = {
	broker: "market",
	handler: "contracts",
	quartermaster: "supply",
	vaultkeeper: "bank",
} as const satisfies Record<MerchantId, string>;
export type MerchantPage = (typeof MERCHANT_PAGES)[MerchantId];

/** Each merchant's on-screen events and the placeholders their lines may use. */
export const MERCHANT_EVENTS = {
	broker: {
		busy: ["sold", "forSale"],
		hot: ["item", "count"],
		listed: ["item", "price"],
		quiet: ["forSale"],
		sale: ["item", "price"],
		wanted: ["item", "count", "price"],
	},
	handler: {
		campaignEnds: ["name", "time"],
		campaignNew: ["name"],
		campaignNone: [],
		campaignSet: ["name", "done", "total"],
		claimReady: ["count", "name"],
		communityDone: ["name"],
		communityGoal: ["name", "progress", "goal", "time"],
		communityNone: [],
		communityShare: ["points"],
		dailies: ["count"],
		dailyFull: ["count"],
		dailyNext: ["time"],
		dailyPlay: [],
		dailyReady: ["count"],
		deadline: ["name", "time"],
		emptyBoard: [],
		mineLive: ["count"],
		mineNone: [],
		newContract: ["name", "reward"],
		overdue: ["name", "fee"],
		restock: ["time"],
		signedOut: [],
		teamNone: [],
		teamRunning: ["name", "server", "time"],
		workshopCount: ["count"],
		workshopEmpty: [],
		workshopJob: ["name", "reward"],
		workshopPost: [],
	},
	quartermaster: {
		dailyDrop: ["item"],
		deal: ["item", "price", "was", "percent"],
		delivery: ["count", "time"],
		dropLow: ["item", "left"],
		dropSoldOut: ["item"],
		empty: [],
		restock: ["time"],
	},
	vaultkeeper: {
		credits: ["credits"],
		empty: [],
		gems: ["gems"],
		signedOut: [],
		waiting: [],
	},
} as const satisfies Record<MerchantId, Record<string, readonly string[]>>;

/**
 * Events only the game plugin (#340) fills, with the placeholders their lines
 * may use. Every merchant has lines for each; the site never says them.
 */
export const MERCHANT_GAME_EVENTS = {
	freebie: ["player", "item"],
	noFunds: ["player"],
	playerNear: ["player"],
	roundLose: [],
	roundStart: [],
	roundWin: ["team"],
	shotAt: ["player"],
	supplyDrop: ["player"],
	waveLost: ["wave"],
	waveStart: ["wave"],
	waveWon: ["wave"],
} as const satisfies Record<string, readonly string[]>;
export type MerchantGameEvent = keyof typeof MERCHANT_GAME_EVENTS;

/** Where a line can be said: on the site, in the game, or both. */
export const MERCHANT_SURFACES = ["site", "game"] as const;
export type MerchantSurface = (typeof MERCHANT_SURFACES)[number];

export interface MerchantEventInfo {
	placeholders: readonly string[];
	surfaces: readonly MerchantSurface[];
}

function eventInfo(id: MerchantId): Record<string, MerchantEventInfo> {
	const info: Record<string, MerchantEventInfo> = {};
	const site: Record<string, readonly string[]> = MERCHANT_EVENTS[id];
	for (const [event, placeholders] of Object.entries(site)) {
		info[event] = { placeholders, surfaces: ["site"] };
	}
	for (const [event, placeholders] of Object.entries(MERCHANT_GAME_EVENTS)) {
		info[event] = { placeholders, surfaces: ["game"] };
	}
	return info;
}

/**
 * Every `onScreen` event of each merchant, with its placeholders and the
 * surfaces that say it. Each side uses only the events it can fill.
 */
export const MERCHANT_EVENT_INFO: Readonly<
	Record<MerchantId, Readonly<Record<string, MerchantEventInfo>>>
> = {
	broker: eventInfo("broker"),
	handler: eventInfo("handler"),
	quartermaster: eventInfo("quartermaster"),
	vaultkeeper: eventInfo("vaultkeeper"),
};

type MerchantEventsById = {
	[K in MerchantId]: keyof (typeof MERCHANT_EVENTS)[K] & string;
};

/**
 * The events of a merchant; of several, any event of any of them. An indexed
 * lookup, not a conditional type, so `MerchantNews<"broker">` fits where any
 * merchant's news is taken.
 */
export type MerchantEvent<Id extends MerchantId> = MerchantEventsById[Id];

export const MERCHANT_INTERACTIONS = [
	"click",
	"hover",
	"hidden",
	"hiddenUndo",
] as const;
export type MerchantInteraction = (typeof MERCHANT_INTERACTIONS)[number];

/** Weapon slots a merchant can hold. */
export const MERCHANT_SLOTS = ["primary", "secondary", "melee"] as const;
export type MerchantSlot = (typeof MERCHANT_SLOTS)[number];

export const MERCHANT_TEAMS = ["red", "blu"] as const;
export type MerchantTeam = (typeof MERCHANT_TEAMS)[number];

/** Longest line, so a bubble stays short on a phone. */
export const MERCHANT_LINE_MAX = 160;

/**
 * Longest line the game can show (its chat bubble), counted with each
 * placeholder at its longest value. Applies to every line the game says.
 */
export const MERCHANT_GAME_LINE_MAX = 120;

/** The longest value of each placeholder in a game line (Steam names: 32). */
export const MERCHANT_PLACEHOLDER_ROOM: Readonly<Record<string, number>> = {
	item: 40,
	player: 32,
	team: 3,
	wave: 3,
};
const PLACEHOLDER_ROOM_DEFAULT = 16;

/** How often a greeting turns into a secret, unless a merchant sets his own. */
export const MERCHANT_SECRET_CHANCE = 0.02;

export interface MerchantLook {
	/** What the easter egg changes; unset fields stay as they are. */
	egg: {
		held?: MerchantSlot;
		items?: number[];
		team?: MerchantTeam;
		weapon?: number;
	};
	/** The slot of the weapon in his hands (stock unless `items` has one). */
	held: MerchantSlot;
	/** TF2 item defindexes he wears or holds. */
	items: number[];
	/** Paint per item: item defindex (as a key) to paint can defindex. */
	paint?: Record<string, number>;
	team: MerchantTeam;
	/** Which of `items` is the weapon in his hands; unset means stock. */
	weapon?: number;
}

export interface MerchantLines {
	greeting: string[];
	interaction: Record<MerchantInteraction, string[]>;
	onScreen: Record<string, string[]>;
	secret: string[];
	/** 0 to 1: how often a greeting is a secret (default MERCHANT_SECRET_CHANCE). */
	secretChance?: number;
}

export interface Merchant {
	class: TfClass;
	id: MerchantId;
	lines: MerchantLines;
	look: MerchantLook;
	name: string;
	page: MerchantPage;
	/**
	 * Game only: stock TF2 soundscripts to play with a line, keyed like the
	 * lines (greeting, secret, click, hover, hidden, hiddenUndo or an event).
	 */
	sounds?: Record<string, string[]>;
}

export interface MerchantFile {
	merchants: Merchant[];
	version: 1;
}

const PLACEHOLDER_RE = /\{(\w+)\}/g;

/** The `{name}` placeholders in a line. */
export function placeholdersOf(line: string): string[] {
	return [...line.matchAll(PLACEHOLDER_RE)].map((match) => match[1] ?? "");
}

/** Fills a line's placeholders; one without a value is left as written. */
export function fillLine(
	line: string,
	values: Readonly<Record<string, string>>
): string {
	return line.replace(PLACEHOLDER_RE, (whole, key: string) =>
		Object.hasOwn(values, key) ? (values[key] ?? whole) : whole
	);
}

/** A random entry of a non-empty list. */
export function pickOne<T>(list: readonly T[], random = Math.random): T {
	const item = list[Math.floor(random() * list.length)] ?? list[0];
	if (item === undefined) {
		throw new Error("pickOne: empty list");
	}
	return item;
}

/** A line's length with each placeholder at its longest value. */
export function gameLineLength(line: string): number {
	return line.replace(PLACEHOLDER_RE, (_whole, key: string) =>
		"x".repeat(MERCHANT_PLACEHOLDER_ROOM[key] ?? PLACEHOLDER_ROOM_DEFAULT)
	).length;
}

// Server boosts (titantf/titan#429) and the levels they add up to (#6311): the
// numbers, the two clocks, the perks and the answer types. No zod, so a page
// can import it. The routes and their schemas are in ./server-boosts. The game
// gets the level, its numbers and the perk texts from the API, so a number here
// is the only place to change it.
import type { FlairLoadout } from "./flair-catalog";
import type { NameTags } from "./name-tags";

const HOUR_MS = 3_600_000;

/** Boosts one Titan+ member has. Both may be on the same server. */
export const SERVER_BOOST_SLOTS = 2;
/**
 * The levels of a boosted server: the boosts it takes and its extra XP. Every
 * boost that counts adds up, also after its 48 hours.
 */
export const SERVER_BOOST_LEVELS = [
	{ boosts: 1, level: 1, xpPct: 20 },
	{ boosts: 4, level: 2, xpPct: 25 },
	{ boosts: 8, level: 3, xpPct: 30 },
] as const;
/** From this level boosters have a mark by their name in that server's chat. */
export const SERVER_BOOST_CHAT_LEVEL = 2;
/** From this level more maps can be nominated in a map vote: so many. */
export const SERVER_BOOST_NOMINATE_LEVEL = 2;
export const SERVER_BOOST_NOMINATIONS = 1;
/** From this level so many more supply drops come an hour. */
export const SERVER_BOOST_DROPS_LEVEL = 3;
export const SERVER_BOOST_DROPS_PER_HOUR = 1;
/** Idle has no supply drops: standing as a target earns this many times the farm time. */
export const SERVER_BOOST_TARGET_TIMES = 2;
/** Dodgeball has no supply drops: this much more extra XP. */
export const SERVER_BOOST_DODGEBALL_XP_PCT = 5;
/** From this level boosters are thanked by name when a map starts. */
export const SERVER_BOOST_THANKS_LEVEL = 3;
/** The extra XP lasts this long, counted from the newest boost. */
export const SERVER_BOOST_XP_HOURS = 48;
/** The same boost can be placed again this many days after it was placed. */
export const SERVER_BOOST_WAIT_DAYS = 7;

/** When the extra XP of boosts placed at `placedAt` ends; null when it is not on. */
export function boostXpEndsAt(
	placedAt: readonly Date[],
	now: Date
): Date | null {
	let newest = 0;
	for (const at of placedAt) {
		const time = at.getTime();
		// A game event can be older than the boost: no XP before it was placed.
		if (time <= now.getTime() && time > newest) {
			newest = time;
		}
	}
	const end = newest + SERVER_BOOST_XP_HOURS * HOUR_MS;
	return newest > 0 && end > now.getTime() ? new Date(end) : null;
}

/** When a boost placed at `placedAt` can be placed again. */
export const boostFreeAt = (placedAt: Date): Date =>
	new Date(placedAt.getTime() + SERVER_BOOST_WAIT_DAYS * 24 * HOUR_MS);

/** 0: no boost counts. */
export type ServerBoostLevel = 0 | 1 | 2 | 3;

/** What a server plays, where that changes a perk. */
export type ServerBoostMode = "dodgeball" | "idle" | "play";

const IDLE_TAG = /^(?:idle|sandbox)$/iu;

/** The mode of a server on `map`: an idle one goes by its tag. */
export function serverBoostMode(
	map: string,
	tags: readonly string[]
): ServerBoostMode {
	if (tags.some((tag) => IDLE_TAG.test(tag.trim()))) {
		return "idle";
	}
	return map.toLowerCase().startsWith("tfdb_") ? "dodgeball" : "play";
}

/** The level of a server with `boosts` that count. */
export function serverBoostLevel(boosts: number): ServerBoostLevel {
	return (
		SERVER_BOOST_LEVELS.findLast((step) => boosts >= step.boosts)?.level ?? 0
	);
}

/** The next level and the boosts missing for it; null at the highest. */
export function nextServerBoostLevel(
	boosts: number
): { level: ServerBoostLevel; missing: number } | null {
	const next = SERVER_BOOST_LEVELS.find((step) => boosts < step.boosts);
	return next ? { level: next.level, missing: next.boosts - boosts } : null;
}

/** Extra XP of a level, while its 48 hours run; 0 without a level. */
export function serverBoostXpPct(
	level: ServerBoostLevel,
	mode: ServerBoostMode
): number {
	const step = SERVER_BOOST_LEVELS.find((row) => row.level === level);
	if (!step) {
		return 0;
	}
	const more = mode === "dodgeball" && level >= SERVER_BOOST_DROPS_LEVEL;
	return step.xpPct + (more ? SERVER_BOOST_DODGEBALL_XP_PCT : 0);
}

const count = (amount: number, one: string, many: string): string =>
	amount === 1 ? `One ${one}` : `${amount} ${many}`;

/**
 * What a level adds to the one before it, for the site, the game and the
 * messages. Only what works in that mode.
 */
export function serverBoostPerks(
	level: ServerBoostLevel,
	mode: ServerBoostMode = "play"
): string[] {
	if (level === 0) {
		return [];
	}
	const perks = [
		`+${serverBoostXpPct(level, mode)}% XP for ${SERVER_BOOST_XP_HOURS} hours from the newest boost`,
	];
	if (level === 1) {
		perks.push("Boosted badge and the level in the server name");
	}
	if (level === SERVER_BOOST_CHAT_LEVEL) {
		perks.push("Boosters get a mark by their name in the server chat");
	}
	if (level === SERVER_BOOST_NOMINATE_LEVEL) {
		perks.push(
			`${count(SERVER_BOOST_NOMINATIONS, "more map", "more maps")} can be nominated per map vote`
		);
	}
	if (level === SERVER_BOOST_DROPS_LEVEL && mode === "play") {
		perks.push(
			`${count(SERVER_BOOST_DROPS_PER_HOUR, "extra supply drop", "extra supply drops")} every hour`
		);
	}
	if (level === SERVER_BOOST_DROPS_LEVEL && mode === "idle") {
		perks.push(
			`Standing as a target earns ${SERVER_BOOST_TARGET_TIMES} times the farm time`
		);
	}
	if (level === SERVER_BOOST_THANKS_LEVEL) {
		perks.push("Boosters are thanked by name when a map starts");
	}
	return perks;
}

/** Everything a server at `level` has now: the XP of that level, once. */
export function serverBoostPerksNow(
	level: ServerBoostLevel,
	mode: ServerBoostMode = "play"
): string[] {
	const [xp, ...own] = serverBoostPerks(level, mode);
	if (!xp) {
		return [];
	}
	const lower = SERVER_BOOST_LEVELS.filter((step) => step.level < level);
	return [
		xp,
		...lower.flatMap((step) => serverBoostPerks(step.level, mode).slice(1)),
		...own,
	];
}

/** The member behind a boost, as the site draws every player. */
export interface ServerBoostPlayer {
	avatar: string;
	/** Staff / Titan+ mark. */
	badge: { kind: "root" | "admin" | "mod" | "plus"; label: string } | null;
	birthday?: boolean;
	flair?: FlairLoadout | null;
	level: number;
	/** "Unknown" when the player has no profile any more. */
	name: string;
	nameColor: string;
	plus: boolean;
	rebirths?: number;
	steamId: string;
	tags?: NameTags | null;
}

/** The boosts of one server, on the server list and the server page. */
export interface ServerBoostMark {
	/** Boosts that count now: at least 1. */
	boosts: number;
	level: ServerBoostLevel;
	mode: ServerBoostMode;
	/** Who boosts it, newest boost first, each member once. */
	players: ServerBoostPlayer[];
	/** ISO end of the extra XP; null when the server has none now. */
	xpEndsAt: string | null;
}

export interface PlacedServerBoost {
	id: string;
	/** ISO time the boost was placed. */
	placedAt: string;
	player: ServerBoostPlayer;
}

export interface BoostedServer {
	/** Newest first. */
	boosts: PlacedServerBoost[];
	level: ServerBoostLevel;
	/** Its map now, "" while the server is down. */
	map: string;
	mode: ServerBoostMode;
	name: string;
	/** Players on it now; null while the server is down. */
	players: number | null;
	/** Where it is: a region id, "HK". */
	region: string;
	serverId: string;
	slots: number;
	xpEndsAt: string | null;
}

/** GET /api/servers/boosts */
export interface ServerBoostList {
	servers: BoostedServer[];
	/** False while the status check does not run: `players` null says nothing. */
	statusKnown: boolean;
}

/** A server a boost can go on. Two can share a name, so it says where it is. */
export interface BoostServer {
	id: string;
	name: string;
	/** Nobody can play on it, or get its extra XP, while this is false. */
	online: boolean;
	/** A region id, "HK". */
	region: string;
}

/** One of the member's own boosts. */
export interface MyServerBoost {
	/** ISO time it can be placed again; null when it can be placed now. */
	freeAt: string | null;
	placedAt: string | null;
	/** Where it is; null when it is not placed or its server is gone. */
	server: BoostServer | null;
	/** 1 or 2. */
	slot: number;
}

/** GET /api/servers/boosts/me */
export interface MyServerBoosts {
	boosts: MyServerBoost[];
	/** Titan+ is active. Without it the boosts sleep. */
	plus: boolean;
	/** Servers a boost can go on: those that are online first, then by name. */
	servers: BoostServer[];
}

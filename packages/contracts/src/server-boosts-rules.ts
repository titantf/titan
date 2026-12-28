// Server boosts (titantf/titan#429): the numbers, the two clocks and the
// answer types. No zod, so a page can import it. The routes and their schemas
// are in ./server-boosts.
import type { FlairLoadout } from "./flair-catalog";
import type { NameTags } from "./name-tags";

const HOUR_MS = 3_600_000;

/** Boosts one Titan+ member has. Both may be on the same server. */
export const SERVER_BOOST_SLOTS = 2;
/** Extra XP for everyone on a boosted server. More boosts never add to it. */
export const SERVER_BOOST_XP_PCT = 20;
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
	/** Its map now, "" while the server is down. */
	map: string;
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

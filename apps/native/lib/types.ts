// Response shapes of the Hono API (apps/server/src/routes/*) used by the app.
// Only the fields the screens read are listed, so additive server changes are
// safe. Move these to the per-package modules in @hype/contracts as they land.

// Core shapes are shared with web via @hype/contracts (server DTOs).
export type {
	ActivityItem,
	Balances,
	CoreNotification as NotificationItem,
	HomeResponse,
	Me,
	UserHit,
} from "@hype/contracts/core";
export type { CursorPage } from "@hype/contracts/pagination";

export interface ItemView {
	description: string;
	image: string;
	name: string;
	/** Shop price in cents. */
	price: number;
	quality: string;
	type: string;
}

export interface InventoryRow extends ItemView {
	/** `name` with its colour codes, when it has any. */
	colouredName?: string;
	count: number;
	favourite: boolean;
	/** A dye's or title's colour, for its drawn picture. */
	function?: string | null;
	id: string;
	itemId: string;
	limited: boolean;
	/** The paint on the copy. */
	paint?: { spec: string } | null;
}

export interface InventoryPage {
	items: InventoryRow[];
	owner: { maxSlots: number; name: string; steamId: string };
	page: number;
	pages: number;
	summary: { held: number; total: number };
	total: number;
}

export interface MarketGroup {
	count: number;
	item: ItemView & { id: string };
	/** Lowest listing price in cents. */
	minPrice: number;
}

// Forum shapes are shared with the server and web.
export type {
	CreateCommentResponse,
	CreateThreadResponse,
	ForumAuthor,
	ForumCategoryDto,
	ForumComment,
	ForumCommentList,
	ReactionGroup,
	ThreadDetail,
	ThreadFeedPage,
	ThreadListItem,
} from "@hype/contracts/forum";

export interface PlayerRef {
	avatar: string;
	name: string;
	nameColor: string;
	steamId: string;
}

export interface OverallRow {
	deaths: number;
	kdr: number;
	kills: number;
	level: number;
	player: PlayerRef;
	rank: number;
	score: number;
}

export interface LivePlayer {
	avatar: string;
	/** No sign of the player for a while. */
	away?: boolean;
	className: string;
	country: string | null;
	level: number;
	name: string;
	plus: boolean;
	profileId: string | null;
	rebirths?: number;
	sessionMinutes: number;
	steamId: string;
	team: "red" | "blu" | "spectator";
}

export interface ServerView {
	address: string;
	alias: string;
	connectUrl: string;
	countryId: string;
	/** The daily raid is on this server now: 2X. */
	dailyRaid?: boolean;
	featured: boolean;
	host: string;
	id: string;
	live: boolean;
	/** Live players (empty for dead servers; may be absent on old payloads). */
	players?: LivePlayer[];
	region: string;
	serverId: string;
	state: {
		bots: number;
		connecting: number;
		currentWave: number;
		hostname: string;
		locked: boolean;
		map: string;
		mapName: string;
		mission: string;
		missionName: string;
		/** null until the server names one. */
		nextMap?: string | null;
		players: number;
		/** Last free slots kept for Titan+ members and staff. */
		reserved?: number;
		seeding?: boolean;
		slots: number;
		status: string;
		totalWaves: number;
	} | null;
	tags: string[];
}

/** `GET /api/servers/:id` */
export interface ServerDetailResponse {
	server: ServerView;
	stats: {
		allTime: { day: string; players: number }[];
		last24h: { date: string; players: number }[];
	};
}

export interface ServersResponse {
	servers: ServerView[];
	/** False while the status check stands still: no state is unknown, not down. */
	statusKnown?: boolean;
	updatedAt: string;
}

export interface PlayerCount {
	ingame: number;
	servers: number;
	total: number;
	web: number;
}

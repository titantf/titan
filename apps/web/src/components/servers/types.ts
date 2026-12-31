// Response shapes of /api/servers/* (see apps/server/src/routes/servers/*).
// Shapes shared with native live in @hype/contracts/servers.
import type { FlairLoadout } from "@hype/contracts/flair-catalog";
import type { NameTags } from "@hype/contracts/name-tags";
import type { ServerBoostMark } from "@hype/contracts/server-boosts-rules";
import type { ServerPlaylist } from "@hype/contracts/server-rotation";
import type {
	DailyRaidInfo,
	ServerCostsResponse,
	ServerStatsResponse,
} from "@hype/contracts/servers";

export interface LivePlayer {
	avatar: string;
	/** AFK in the game right now (#200). Absent when not. */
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

export interface ServerState {
	bots: number;
	connecting: number;
	currentWave: number;
	gameVersion: string;
	hostname: string;
	hostnameRaw: string;
	locked: boolean;
	map: string;
	/** The map's picture from the maps database; absent when it has none. */
	mapCover?: string;
	mapName: string;
	/** When the current map started (seen to change); null: not seen yet. */
	mapSince: string | null;
	mission: string;
	missionName: string;
	/** The server's own next map (sm_nextmap); null until it names one. */
	nextMap: string | null;
	pingId: string;
	players: number;
	pluginVersion: string;
	/** Last free slots kept for Titan+ members and staff (#1479). */
	reserved?: number;
	seeding: boolean;
	slots: number;
	smVersion: string;
	status: string;
	totalWaves: number;
}

/**
 * A server's sponsor: the player who pays for it (#672, #956), with what the
 * feed's player reference draws (#1169): the API sends the feed's
 * AuthorSummary. Spelled out here, not imported, because the launcher reads
 * this file too. `name` is "" when unset (show the SteamID then).
 */
export interface ServerSponsor {
	avatar: string;
	/** Staff / Titan+ mark. */
	badge: { kind: "root" | "admin" | "mod" | "plus"; label: string } | null;
	birthday?: boolean;
	flair?: FlairLoadout | null;
	level: number;
	name: string;
	nameColor: string;
	plus: boolean;
	rebirths?: number;
	steamId: string;
	tags?: NameTags | null;
}

export interface ServerView {
	address: string;
	alias: string;
	/**
	 * Who boosts this server (#429) and its level; null when nobody does. Only on the full
	 * server list and the server page.
	 */
	boost?: ServerBoostMark | null;
	connectUrl: string;
	countryId: string;
	dailyRaid: boolean;
	featured: boolean;
	flagId: string;
	host: string;
	id: string;
	/** Last proof of life (A2S answer or plugin event). */
	lastHeartbeatAt: string | null;
	live: boolean;
	nodeId: string;
	/**
	 * An https address on the same machine as this server that answers at
	 * once. The browser times it to show the player's own ping. Empty: no
	 * ping shown. Only what `pingTarget` (@hype/contracts/servers) accepts.
	 */
	pingUrl: string;
	players: LivePlayer[];
	/** The pool it plays and the group of the map on now; null without one. */
	playlist: ServerPlaylist | null;
	region: string;
	/** Bumped on every visible change of this server. */
	revision: number;
	serverId: string;
	/**
	 * The player who sponsors this server (#956); null when nobody does.
	 * Only on the full server list and the server page.
	 */
	sponsor?: ServerSponsor | null;
	state: ServerState | null;
	tags: string[];
	/** When this server's visible state last changed. */
	updatedAt: string | null;
}

export interface BrowserSection {
	key: string;
	serverIds: string[];
	title: string;
}

export interface RegionAggregate {
	players: number;
	region: string;
	servers: number;
	slots: number;
	width: number;
}

export type DailyRaid = DailyRaidInfo;

export interface BrowserResponse {
	countries: Record<string, number>;
	dailyRaid: DailyRaid | null;
	region: string;
	regions: RegionAggregate[];
	/** Changes whenever any listed server changes. */
	revision: number;
	sections: BrowserSection[];
	servers: ServerView[];
	/** False: the status check stopped, so a null `state` means unknown. */
	statusKnown?: boolean;
	updatedAt: string;
}

export type CostsResponse = ServerCostsResponse;

export type StatsResponse = ServerStatsResponse;

export interface TopServerItem {
	address: string;
	connecting: number;
	connectUrl: string;
	countryId: string;
	flagId: string;
	hostname: string;
	map: string;
	players: number;
	serverId: string;
	slots: number;
}

export interface NewMapItem {
	/** @deprecated alias of `id` (removed after 2027-01-31). */
	_id?: string;
	addedAt: string;
	id: string;
	map: string;
	thumbnailUrl: string;
}

/** `GET /api/servers/maps/info/:map`: the map page and a server's map history. */
export interface MapInfo {
	addedAt: string | null;
	downloadUrl: string | null;
	/** Daily peak of human players on the map, last 30 days, oldest first. */
	history: { day: string; peak: number }[];
	map: string;
	servers: ServerView[];
	thumbnailUrl: string;
}

export interface MapsResponse {
	fastDlBaseUrl: string;
	items: NewMapItem[];
}

export interface MapRequestItem {
	/** @deprecated alias of `id` (removed after 2027-01-31). */
	_id?: string;
	createdAt: string;
	id: string;
	link: string;
	mapName: string;
	/** Its conversation at /tickets/:number; null when there is none. */
	number?: number | null;
	reason: string;
	reviewNote: string;
	status: "open" | "accepted" | "rejected" | "done";
	type: string;
}

export interface CommandItem {
	/** @deprecated alias of `id` (removed after 2027-01-31). */
	_id?: string;
	alias: string;
	category: string;
	command: string;
	description: string;
	id: string;
}

export interface DisconnectItem {
	createdAt: string;
	hostname: string;
	id: number | string;
	map: string;
	name: string;
	reason: string;
}

export interface GameVersion {
	build: number;
	buildName: string;
	commit: string;
	major: number;
	minor: number;
	releasedAt?: string | null;
	required: boolean;
	revision: number;
	updatedAt: string | null;
	version: string;
}

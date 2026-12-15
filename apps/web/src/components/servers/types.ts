// Response shapes of /api/servers/* (see apps/server/src/routes/servers/*).
// Shapes shared with native live in @hype/contracts/servers.
import type {
	DailyRaidInfo,
	ServerCostsResponse,
	ServerStatsResponse,
} from "@hype/contracts/servers";

export interface LivePlayer {
	avatar: string;
	className: string;
	country: string | null;
	level: number;
	name: string;
	plus: boolean;
	profileId: string | null;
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
	mapName: string;
	mission: string;
	missionName: string;
	pingId: string;
	players: number;
	pluginVersion: string;
	seeding: boolean;
	slots: number;
	smVersion: string;
	status: string;
	totalWaves: number;
}

export interface ServerView {
	address: string;
	alias: string;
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
	region: string;
	/** Bumped on every visible change of this server. */
	revision: number;
	serverId: string;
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
	required: boolean;
	revision: number;
	updatedAt: string | null;
	version: string;
}

// Game-server data the chat needs (channel list, live status, players in a
// channel). That data (legacy heartbeat_nodes /
// heartbeat_ping / heartbeat_players / connect / disconnect) is owned by the
// servers package, so chat reads it through this small adapter. The servers
// package (or the integrator) registers an implementation at startup with
// `registerChatServerDirectory`; until then chat works with the Global channel
// and any channel that already has messages.

/** One game server as shown in the chat channel list. */
export interface ChatServer {
	/** Players currently connecting. */
	connecting: number;
	/** Country code / label (legacy heartbeat_nodes.country_id). */
	countryId: string;
	/** Flag image code (legacy heartbeat_nodes.flag_id). */
	flagId: string;
	/** Raw hostname from the latest ping ("" when offline). */
	hostname: string;
	/** Channel id = "ip:port" (legacy heartbeat_nodes.serverip). */
	ip: string;
	map: string;
	/** Pinged within the last 180 s. */
	online: boolean;
	players: number;
	/** Region sort key (legacy region_id, listed DESC). */
	regionId: string;
	slots: number;
}

/** What the registry calls a server, to name its lines in Global (titantf/titan#1353). */
export interface ChatServerName {
	/** Registry alias: a display name, or a connect address on some rows. */
	alias: string;
	/** Hostname of its latest live state, kept while it is down ("" when never heard). */
	hostname: string;
	/** Channel id = "ip:port". */
	ip: string;
	/** Place code every screen shows ("HK", "US", "DE"; `serverPlaceCode`). */
	place: string;
}

export interface ChatServerDirectory {
	/** Every registered server, online or not. */
	listServers: () => Promise<ChatServer[]>;
	/** SteamID64s currently on `ip` (latest ping), or on every live server when `ip` is null. */
	playersIn: (ip: string | null) => Promise<string[]>;
	/**
	 * Every registered server's names, listed or not, up or down (none: lines
	 * show the name stored with them).
	 */
	serverNames?: () => Promise<ChatServerName[]>;
}

const emptyDirectory: ChatServerDirectory = {
	listServers: () => Promise.resolve([]),
	playersIn: () => Promise.resolve([]),
};

let directory: ChatServerDirectory = emptyDirectory;
let registered = false;

/** Plug in the servers package's implementation. */
export function registerChatServerDirectory(impl: ChatServerDirectory): void {
	directory = impl;
	registered = true;
}

/** The current directory (an empty one until registered). */
export const chatServerDirectory = (): ChatServerDirectory => directory;

/** Whether a real directory was registered (channel validation relies on it). */
export const hasChatServerDirectory = (): boolean => registered;

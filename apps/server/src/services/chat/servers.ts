// Game-server data the chat needs (channel list, live status, players in a
// channel, join/leave events). That data (legacy heartbeat_nodes /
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

/** A player connecting to / leaving a server (legacy connect / disconnect rows). */
export interface ChatPresenceEvent {
	at: Date;
	/** Unique, stable id (used for de-duplication on the client). */
	id: string;
	kind: "join" | "leave";
	/** Server "ip:port". */
	serverIp: string;
	serverName: string;
	steamId: string;
}

/**
 * A collection whose inserted documents are join/leave events. The live chat
 * feed (live/feed.ts) reads them from the change stream instead of polling
 * `presenceEvents`.
 */
export interface ChatPresenceSource {
	collection: string;
	/** The event of one inserted document (null when it is not one). */
	toEvent: (doc: Record<string, unknown>) => ChatPresenceEvent | null;
}

export interface ChatServerDirectory {
	/** Every registered server, online or not. */
	listServers: () => Promise<ChatServer[]>;
	/** SteamID64s currently on `ip` (latest ping), or on every live server when `ip` is null. */
	playersIn: (ip: string | null) => Promise<string[]>;
	/**
	 * Join/leave events strictly after `after` (oldest first), for one server or
	 * all servers when `ip` is null.
	 */
	presenceEvents: (
		ip: string | null,
		options: { after: Date; limit: number }
	) => Promise<ChatPresenceEvent[]>;
	/** Where join/leave events are written (none: no live join/leave lines). */
	presenceSources?: () => ChatPresenceSource[];
}

const emptyDirectory: ChatServerDirectory = {
	listServers: () => Promise.resolve([]),
	playersIn: () => Promise.resolve([]),
	presenceEvents: () => Promise.resolve([]),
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

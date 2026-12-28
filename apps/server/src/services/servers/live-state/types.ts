// Types of the live server state (one `ServerLive` document per server).
import type { mongoose, ServerLiveSource, ServerRestartCause } from "@hype/db";

type ObjectId = mongoose.Types.ObjectId;

/** Who wrote a part, and the order key of that write. */
export interface Stamp {
	at: Date;
	/** Plugin install id ("" for A2S and the legacy POST /heartbeat). */
	install: string;
	/** Outbox event seq inside `install` (0 when not an outbox event). */
	seq: number;
	source: ServerLiveSource;
}

export interface LivePlayerRow {
	/** AFK in the game right now (#200). */
	afk?: boolean;
	class: number;
	joinedAt: Date | null;
	name: string;
	score: number;
	stamp?: Stamp | null;
	/** "" for rows from A2S_PLAYER. */
	steamId: string;
	team: number;
	/** Since when they are on that team; absent on rows from before #1747. */
	teamAt?: Date | null;
}

export interface Tombstone {
	stamp: Stamp;
	steamId: string;
}

export interface LiveStamps {
	counts?: Stamp | null;
	info?: Stamp | null;
	list?: Stamp | null;
	round?: Stamp | null;
	versions?: Stamp | null;
}

/** Entity slots at the last snapshot (#410). */
export interface LiveEntities {
	count: number;
	limit: number;
	/** Most in use since the snapshot before. */
	peak: number;
}

/** The last restart of the server process the snapshots showed (#412). */
export interface LiveRestart {
	cause: ServerRestartCause;
	/** The snapshot that showed it. */
	seenAt: Date;
	/** When the new process started. */
	startedAt: Date;
}

/** A `ServerLive` document as read with `.lean()` (or a fresh one). */
export interface LiveState {
	_id?: ObjectId;
	a2s: {
		answeredAt: Date | null;
		/** Answers in a row that counted nobody; absent in old documents. */
		empty?: number;
		error: string;
		polledAt: Date | null;
		rttMs: number | null;
	};
	bots: number;
	connecting: number;
	currentWave: number;
	/** Last sign of life before the last outage; null when none was seen. */
	downSince: Date | null;
	gameVersion: string;
	/** Real players who are not in `players`: our own target (#1950). */
	hidden?: number;
	hostname: string;
	lastSeenAt: Date | null;
	left: Tombstone[];
	/** The outage cleared the list and no full one came since; absent in old documents. */
	listPartial?: boolean;
	locked: boolean;
	map: string;
	/** When the current map came on; null when its start was not seen. */
	mapSince: Date | null;
	misses: number;
	mission: string;
	/** The map that comes next (`sm_nextmap`); null while unknown. */
	nextMap: string | null;
	online: boolean;
	playerList: LivePlayerRow[];
	/** People only: bots and clients still connecting are not in it. */
	players: number;
	plugin: {
		at: Date | null;
		entities: LiveEntities | null;
		restart: LiveRestart | null;
		snapshotAt: Date | null;
		startedAt: Date | null;
		type: string;
	};
	pluginVersion: string;
	/** Last free slots kept for Titan+ and staff (#1479); absent in old documents. */
	reserved?: number;
	revision: number;
	serverId: ObjectId;
	since: Date | null;
	slots: number;
	smVersion: string;
	stamps: LiveStamps;
	status: string;
	totalWaves: number;
	updatedAt: Date | null;
	version: number;
}

/** A full plugin snapshot (`server.heartbeat` / POST /heartbeat). */
export interface SnapshotInput {
	bots: number;
	connecting: number;
	currentWave: number;
	/** Entity slots in use, their peak since the last snapshot and the limit (#410). */
	entities?: { count: number; limit: number; peak: number };
	gameVersion: string;
	/** Real players who are not in `players`: our own target (#1950). */
	hidden?: number;
	hostname: string;
	/** How the process before this one ended (unix seconds; #412). */
	lastExit?: { at: number; clean: boolean };
	locked: boolean;
	map: string;
	mission: string;
	playerList: {
		/** AFK right now (#200); older plugins omit it. */
		afk?: boolean;
		class: number;
		name?: string;
		score?: number;
		sessionTime: number;
		steamId: string;
		team: number;
	}[];
	players: number;
	pluginVersion: string;
	/** Last free slots kept for Titan+ and staff (#1479); older plugins omit it. */
	reserved?: number;
	slots: number;
	smVersion: string;
	status: string;
	totalWaves: number;
	/** Seconds the server process has run. */
	uptimeS?: number;
}

/** One plugin change applied to the live document. */
export type PluginChange =
	| {
			gameVersion: string;
			hostname: string;
			kind: "map";
			locked: boolean;
			map: string;
			mission: string;
			pluginVersion: string;
			reserved?: number;
			slots: number;
			smVersion: string;
			totalWaves: number;
	  }
	| {
			currentWave: number;
			kind: "round";
			status: string;
			totalWaves: number;
	  }
	| {
			action: "join" | "update" | "leave";
			afk?: boolean;
			class: number;
			kind: "player";
			name: string;
			score: number;
			steamId: string;
			team: number;
	  }
	| ({ kind: "snapshot" } & SnapshotInput);

/** What the in-process publish function hands to subscribers (browser push). */
export interface ServerLiveChange {
	online: boolean;
	revision: number;
	serverId: string;
	updatedAt: Date;
}

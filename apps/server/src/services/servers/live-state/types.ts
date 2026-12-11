// Types of the live server state (one `ServerLive` document per server).
import type { mongoose, ServerLiveSource } from "@hype/db";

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
	class: number;
	joinedAt: Date | null;
	name: string;
	score: number;
	stamp?: Stamp | null;
	/** "" for rows from A2S_PLAYER. */
	steamId: string;
	team: number;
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

/** A `ServerLive` document as read with `.lean()` (or a fresh one). */
export interface LiveState {
	_id?: ObjectId;
	a2s: {
		answeredAt: Date | null;
		error: string;
		polledAt: Date | null;
		rttMs: number | null;
	};
	bots: number;
	connecting: number;
	currentWave: number;
	gameVersion: string;
	hostname: string;
	lastSeenAt: Date | null;
	left: Tombstone[];
	locked: boolean;
	map: string;
	misses: number;
	mission: string;
	online: boolean;
	playerList: LivePlayerRow[];
	players: number;
	plugin: { at: Date | null; snapshotAt: Date | null; type: string };
	pluginVersion: string;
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
	gameVersion: string;
	hostname: string;
	locked: boolean;
	map: string;
	mission: string;
	playerList: {
		class: number;
		name?: string;
		score?: number;
		sessionTime: number;
		steamId: string;
		team: number;
	}[];
	players: number;
	pluginVersion: string;
	slots: number;
	smVersion: string;
	status: string;
	totalWaves: number;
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

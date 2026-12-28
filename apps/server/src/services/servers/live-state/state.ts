// Shared rules of the live server state: a fresh document, the order of two
// writes, freshness of each source, liveness and the visible digest that
// decides when `revision` moves.
import {
	HEARTBEAT_LIVE_SECONDS,
	type mongoose,
	SERVER_LIVE_MAX_MISSES,
	SERVER_LIVE_POLL_SECONDS,
	SERVER_LIVE_SNAPSHOT_SECONDS,
} from "@hype/db";

import type { LiveState, Stamp } from "./types";

/** A2S data younger than this (3 polls) outranks plugin data for shared fields. */
export const A2S_FRESH_MS =
	SERVER_LIVE_MAX_MISSES * SERVER_LIVE_POLL_SECONDS * 1000;
/** The poller counts as running while its last poll of a server is younger than this. */
export const POLLER_ACTIVE_MS = 4 * SERVER_LIVE_POLL_SECONDS * 1000;
/** A plugin list younger than this (snapshot interval + 1 min) wins over A2S_PLAYER. */
export const PLUGIN_LIST_FRESH_MS = (SERVER_LIVE_SNAPSHOT_SECONDS + 60) * 1000;

export function emptyLive(serverId: mongoose.Types.ObjectId): LiveState {
	return {
		a2s: {
			answeredAt: null,
			empty: 0,
			error: "",
			polledAt: null,
			rttMs: null,
		},
		bots: 0,
		connecting: 0,
		currentWave: 0,
		downSince: null,
		gameVersion: "",
		hidden: 0,
		hostname: "",
		lastSeenAt: null,
		left: [],
		listPartial: false,
		locked: false,
		map: "",
		mapSince: null,
		misses: 0,
		mission: "",
		nextMap: null,
		online: false,
		playerList: [],
		players: 0,
		plugin: {
			at: null,
			entities: null,
			restart: null,
			snapshotAt: null,
			startedAt: null,
			type: "",
		},
		pluginVersion: "",
		reserved: 0,
		revision: 0,
		serverId,
		since: null,
		slots: 0,
		smVersion: "",
		stamps: {},
		status: "",
		totalWaves: 0,
		updatedAt: null,
		version: 0,
	};
}

/** A server that came back within this time is still "just back". */
export const JUST_BACK_MS = 2 * 60_000;

/** How long a server was away: down now or just back up, else 0. */
export function awayMs(
	doc: Pick<LiveState, "downSince" | "online" | "since">,
	now: Date
): number {
	if (!doc.since) {
		return 0;
	}
	const since = new Date(doc.since).getTime();
	const ago = now.getTime() - since;
	if (!doc.online) {
		return Math.max(0, ago);
	}
	return doc.downSince && ago < JUST_BACK_MS
		? Math.max(0, since - new Date(doc.downSince).getTime())
		: 0;
}

export const a2sStamp = (now: Date): Stamp => ({
	at: now,
	install: "",
	seq: 0,
	source: "a2s",
});

/**
 * Whether `next` is a newer write than `prev` (true when there is no `prev`;
 * equal times count as newer). Two events of the same plugin
 * install are ordered by their outbox seq (exact, and a redelivered event
 * with the same seq is not newer); anything else by time.
 */
export function isNewer(prev: Stamp | null | undefined, next: Stamp): boolean {
	if (!prev) {
		return true;
	}
	if (
		prev.source === "plugin" &&
		next.source === "plugin" &&
		prev.install !== "" &&
		prev.install === next.install
	) {
		return next.seq > prev.seq;
	}
	return next.at.getTime() >= new Date(prev.at).getTime();
}

const ageMs = (at: Date | null | undefined, now: Date) =>
	at ? now.getTime() - new Date(at).getTime() : Number.POSITIVE_INFINITY;

/** A2S answered within the last 3 polls. */
export const a2sFresh = (doc: LiveState, now: Date) =>
	ageMs(doc.a2s.answeredAt, now) < A2S_FRESH_MS;

/** The plugin wrote the player list within the snapshot interval (+1 min). */
export const pluginListFresh = (doc: LiveState, now: Date) =>
	doc.stamps.list?.source === "plugin" &&
	ageMs(doc.stamps.list.at, now) < PLUGIN_LIST_FRESH_MS;

/**
 * The fresh plugin list names everyone: a snapshot (the full list) came
 * within the same time. After a longer silence, or after the server was down,
 * single events list only the players they are about, until the next snapshot.
 */
export const pluginListComplete = (doc: LiveState, now: Date) =>
	!doc.listPartial &&
	pluginListFresh(doc, now) &&
	ageMs(doc.plugin.snapshotAt, now) < PLUGIN_LIST_FRESH_MS;

/**
 * The plugin missed a snapshot: it is gone or cannot reach the API, and what
 * only it reports may be long over. False for a server that never had it.
 */
export const pluginSilent = (doc: LiveState, now: Date) =>
	doc.plugin.at !== null && ageMs(doc.plugin.at, now) >= PLUGIN_LIST_FRESH_MS;

/**
 * Forget the mission, the round state and the waves. `until`: the last moment
 * they were known to be true, so any later plugin event still applies.
 */
export function clearRound(doc: LiveState, until: Date): void {
	doc.mission = "";
	doc.status = "";
	doc.currentWave = 0;
	doc.totalWaves = 0;
	doc.stamps.round = a2sStamp(new Date(until));
}

/** The server browser cuts a name to this. */
const BROWSER_NAME_LENGTH = 31;

/** Whether a server with this map and mission plays MvM. */
export const playsMvm = (map: string, mission: string) =>
	mission !== "" || map.toLowerCase().startsWith("mvm_");

/**
 * Whether `seen` is a mission of `map`, not another map. TF2 tells the server
 * browser (A2S) the name of an MvM server's mission file in place of its map:
 * "mvm_decoy_adv_ambush", cut to 31 letters. A file without the map in its name
 * is known by `mission`, as the plugin reports it.
 */
export function namesMission(
	seen: string,
	map: string,
	mission: string
): boolean {
	const name = seen.toLowerCase();
	const own = map.toLowerCase();
	if (own === "" || name === own || !playsMvm(own, mission)) {
		return false;
	}
	return (
		name.startsWith(`${own}_`.slice(0, BROWSER_NAME_LENGTH)) ||
		(mission !== "" &&
			name === mission.toLowerCase().slice(0, BROWSER_NAME_LENGTH))
	);
}

/** A plugin event this recent proves the server alive (same window as 3 polls). */
export const pluginProvesLife = (at: Date, now: Date) =>
	ageMs(at, now) < A2S_FRESH_MS;

/** The A2S poller checked this server within the last 4 polls. */
export const pollerActive = (doc: LiveState, now: Date) =>
	ageMs(doc.a2s.polledAt, now) < POLLER_ACTIVE_MS;

/**
 * Whether readers show the server as live. While the A2S poller runs, its
 * verdict (`online`: answered, offline after 3 misses in a row). When it does
 * not run (jobs off in development, or the poller stopped), the legacy rule
 * on plugin data: live if the plugin reported within 180 s.
 */
export function isLive(doc: LiveState, now = new Date()): boolean {
	if (pollerActive(doc, now)) {
		return doc.online;
	}
	return ageMs(doc.plugin.at, now) < HEARTBEAT_LIVE_SECONDS * 1000;
}

/**
 * Everything readers show. A change bumps `revision` (and is published);
 * telemetry (poll times, RTT, misses), scores and join times do not.
 */
export function visibleDigest(doc: LiveState): string {
	return JSON.stringify([
		doc.online,
		doc.since ? new Date(doc.since).getTime() : 0,
		doc.hostname,
		doc.map,
		doc.mapSince ? new Date(doc.mapSince).getTime() : 0,
		doc.nextMap,
		doc.mission,
		doc.status,
		doc.currentWave,
		doc.totalWaves,
		doc.players,
		doc.connecting,
		doc.bots,
		doc.slots,
		doc.reserved ?? 0,
		doc.hidden ?? 0,
		doc.locked,
		doc.gameVersion,
		doc.pluginVersion,
		doc.smVersion,
		doc.playerList.map((p) => [
			p.steamId,
			p.name,
			p.team,
			p.class,
			p.afk ?? false,
		]),
	]);
}

/**
 * Map bookkeeping after any write (A2S or plugin): a new map starts its
 * clock, unless the old map was not known (a first sight is not a start),
 * and a next map the write did not set belongs to the old map.
 */
export function trackMap(
	base: LiveState,
	next: LiveState,
	now: Date
): LiveState {
	if (next.map === base.map) {
		return next;
	}
	next.mapSince = base.map === "" || next.map === "" ? null : now;
	if (next.nextMap === base.nextMap) {
		next.nextMap = null;
	}
	return next;
}

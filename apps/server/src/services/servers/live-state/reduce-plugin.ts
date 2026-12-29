// Plugin changes applied to a live document (pure: mutates and returns the
// copy it is given). Every part is written only by a newer write (order key
// per part); fields A2S also reports are taken from the plugin only while
// A2S is not fresh, except the map of a `server.map` event and of MvM, and
// the bots: A2S also counts SourceTV and MvM robots (#4919).
import type { ServerRestartCause } from "@hype/db";

import { applyPlayerChange, reconcilePlayers } from "./players";
import {
	a2sFresh,
	isNewer,
	namesMission,
	playsMvm,
	pluginProvesLife,
} from "./state";
import type { LiveState, PluginChange, SnapshotInput, Stamp } from "./types";

const later = (a: Date | null, b: Date): Date =>
	a && new Date(a).getTime() > b.getTime() ? a : b;

const EVENT_TYPES: Record<PluginChange["kind"], string> = {
	map: "server.map",
	player: "server.player",
	round: "server.round",
	snapshot: "server.heartbeat",
};

function proveLife(
	doc: LiveState,
	change: PluginChange,
	mark: Stamp,
	now: Date
) {
	const at = new Date(mark.at);
	doc.plugin = {
		...doc.plugin,
		at: later(doc.plugin.at, at),
		type: EVENT_TYPES[change.kind],
	};
	if (!pluginProvesLife(at, now)) {
		return; // an outbox backlog: history, not proof the server is up now
	}
	doc.lastSeenAt = later(doc.lastSeenAt, at);
	if (!doc.online) {
		doc.online = true;
		doc.since = now;
	}
}

function setVersions(
	doc: LiveState,
	v: { pluginVersion: string; smVersion: string },
	mark: Stamp
) {
	if (isNewer(doc.stamps.versions, mark)) {
		doc.pluginVersion = v.pluginVersion;
		doc.smVersion = v.smVersion;
		doc.stamps.versions = mark;
	}
}

function setInfo(
	doc: LiveState,
	v: Pick<SnapshotInput, "gameVersion" | "hostname" | "locked" | "slots">,
	now: Date
) {
	if (a2sFresh(doc, now)) {
		return; // A2S reports these itself every 15 s
	}
	doc.hostname = v.hostname;
	doc.slots = v.slots;
	doc.locked = v.locked;
	doc.gameVersion = v.gameVersion;
}

/** Of MvM only the plugin knows the map: A2S has the mission (./state). */
function setMvmMap(
	doc: LiveState,
	{ map, mission }: Pick<SnapshotInput, "map" | "mission">,
	mark: Stamp,
	now: Date
) {
	const newer =
		isNewer(doc.stamps.info, mark) || namesMission(doc.map, map, mission);
	if (
		map !== "" &&
		newer &&
		playsMvm(map, mission) &&
		pluginProvesLife(mark.at, now)
	) {
		doc.map = map;
	}
}

/**
 * Why the process before this one ended. `exit` is what the host wrote down
 * at the last stop; one older than that process's last snapshot is not about
 * it, so it went without a stop at all (the machine died).
 */
function restartCause(
	exit: SnapshotInput["lastExit"],
	previousSnapshot: Date
): ServerRestartCause {
	if (!exit) {
		return "unknown"; // a host that does not write it down
	}
	if (exit.at * 1000 < previousSnapshot.getTime()) {
		return "vanished";
	}
	return exit.clean ? "planned" : "crashed";
}

/**
 * Entity slots, and restarts of the server process: one that started after
 * the previous snapshot. A map change or a plugin update keeps the process,
 * so neither counts.
 */
function trackProcess(doc: LiveState, s: SnapshotInput, at: Date) {
	doc.plugin.entities = s.entities ? { ...s.entities } : null;
	if (s.uptimeS === undefined) {
		return; // older plugin
	}
	const startedAt = new Date(at.getTime() - s.uptimeS * 1000);
	const previous = doc.plugin.snapshotAt && new Date(doc.plugin.snapshotAt);
	if (previous && startedAt > previous) {
		doc.plugin.restart = {
			cause: restartCause(s.lastExit, previous),
			seenAt: at,
			startedAt,
		};
		if (doc.mapSince && new Date(doc.mapSince) < startedAt) {
			doc.mapSince = startedAt; // the same map, but from its start again
		}
	}
	doc.plugin.startedAt = startedAt;
}

function applySnapshot(
	doc: LiveState,
	s: SnapshotInput,
	mark: Stamp,
	now: Date
) {
	const at = new Date(mark.at);
	const newestSnapshot =
		!doc.plugin.snapshotAt ||
		at.getTime() >= new Date(doc.plugin.snapshotAt).getTime();
	if (newestSnapshot) {
		trackProcess(doc, s, at); // reads the previous snapshotAt
		doc.plugin.snapshotAt = at;
		doc.connecting = s.connecting;
		doc.reserved = s.reserved ?? 0; // A2S does not know it
		doc.hidden = s.hidden ?? 0; // A2S counts them as players
		doc.bots = s.bots; // applyA2sAnswer leaves them to the plugin
	}
	if (isNewer(doc.stamps.info, mark) && !a2sFresh(doc, now)) {
		setInfo(doc, s, now);
		doc.map = s.map;
		doc.stamps.info = mark;
	}
	setMvmMap(doc, s, mark, now);
	if (isNewer(doc.stamps.counts, mark) && !a2sFresh(doc, now)) {
		doc.players = s.players;
		doc.stamps.counts = mark;
	}
	if (isNewer(doc.stamps.round, mark)) {
		doc.mission = s.mission;
		doc.status = s.status;
		doc.currentWave = s.currentWave;
		doc.totalWaves = s.totalWaves;
		doc.stamps.round = mark;
	}
	setVersions(doc, s, mark);
	if (reconcilePlayers(doc, s.playerList, mark) && newestSnapshot) {
		doc.listPartial = false;
	}
}

/** Apply one plugin event (or snapshot) written at `mark`. */
export function applyPluginChange(
	doc: LiveState,
	change: PluginChange,
	mark: Stamp,
	now: Date
): LiveState {
	proveLife(doc, change, mark, now);
	switch (change.kind) {
		case "map":
			if (isNewer(doc.stamps.info, mark)) {
				setInfo(doc, change, now);
				doc.map = change.map;
				doc.reserved = change.reserved ?? 0;
				doc.stamps.info = mark;
			}
			setMvmMap(doc, change, mark, now);
			if (isNewer(doc.stamps.round, mark)) {
				doc.mission = change.mission;
				doc.totalWaves = change.totalWaves;
				doc.currentWave = 0;
				doc.status = "";
				doc.stamps.round = mark;
			}
			setVersions(doc, change, mark);
			break;
		case "round":
			if (isNewer(doc.stamps.round, mark)) {
				doc.status = change.status;
				doc.currentWave = change.currentWave;
				doc.totalWaves = change.totalWaves;
				doc.stamps.round = mark;
			}
			break;
		case "player":
			applyPlayerChange(doc, change, mark, now);
			break;
		case "snapshot":
			applySnapshot(doc, change, mark, now);
			break;
		default:
			break;
	}
	return doc;
}

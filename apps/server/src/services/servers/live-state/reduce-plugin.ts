// Plugin changes applied to a live document (pure: mutates and returns the
// copy it is given). Every part is written only by a newer write (order key
// per part); fields A2S also reports are taken from the plugin only while
// A2S is not fresh, except the map of a `server.map` event.
import { applyPlayerChange, reconcilePlayers } from "./players";
import { a2sFresh, isNewer, pluginProvesLife } from "./state";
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
		doc.plugin.snapshotAt = at;
		doc.connecting = s.connecting;
	}
	if (isNewer(doc.stamps.info, mark) && !a2sFresh(doc, now)) {
		setInfo(doc, s, now);
		doc.map = s.map;
		doc.stamps.info = mark;
	}
	if (isNewer(doc.stamps.counts, mark) && !a2sFresh(doc, now)) {
		doc.players = s.players;
		doc.bots = s.bots;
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
	reconcilePlayers(doc, s.playerList, mark);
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
				doc.stamps.info = mark;
			}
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
			applyPlayerChange(doc, change, mark);
			break;
		case "snapshot":
			applySnapshot(doc, change, mark, now);
			break;
		default:
			break;
	}
	return doc;
}

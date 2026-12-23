// A2S poll results applied to a live document (pure: mutates and returns the
// copy it is given). Online = answered; offline after 3 missed polls in a
// row, unless a plugin event in the same window proves the server alive.
import {
	SERVER_LIVE_MAX_MISSES,
	SERVER_LIVE_MAX_PLAYERS,
	SERVER_LIVE_POLL_SECONDS,
} from "@hype/db";

import type { A2SInfo, A2SPlayer } from "../a2s";
import { dropGonePlayers } from "./players";
import { a2sStamp, pluginListFresh, pluginProvesLife } from "./state";
import type { LiveState } from "./types";

const latest = (a: Date | null, b: Date): Date =>
	a && new Date(a).getTime() > b.getTime() ? a : b;

/** The server answered A2S_INFO (and A2S_PLAYER when it was asked). */
export function applyA2sAnswer(
	doc: LiveState,
	answer: {
		info: A2SInfo;
		/** Undefined: not asked, or the rules did not answer (keep the last). */
		nextMap?: string | null;
		players: A2SPlayer[] | null;
		rttMs: number;
	},
	now: Date
): LiveState {
	const stamp = a2sStamp(now);
	const lastAnswer = doc.a2s.answeredAt;
	doc.a2s = { answeredAt: now, error: "", polledAt: now, rttMs: answer.rttMs };
	doc.misses = 0;
	doc.lastSeenAt = latest(doc.lastSeenAt, now);
	if (!doc.online) {
		doc.online = true;
		doc.since = now;
	}
	const { info } = answer;
	if (info.map !== doc.map && doc.map !== "") {
		// New map seen by A2S first: the old map's round state is void. The
		// reset is stamped with the last answer that still showed the old map,
		// so the plugin's (later) events of the new map still apply.
		doc.mission = "";
		doc.status = "";
		doc.currentWave = 0;
		doc.totalWaves = 0;
		doc.stamps.round = a2sStamp(lastAnswer ? new Date(lastAnswer) : now);
	}
	doc.hostname = info.name;
	doc.map = info.map;
	if (answer.nextMap !== undefined) {
		doc.nextMap = answer.nextMap;
	}
	doc.slots = info.maxPlayers;
	doc.locked = info.locked;
	doc.gameVersion = info.version;
	doc.stamps.info = stamp;

	if (info.players - info.bots <= 0) {
		// Not even a client that is still connecting: whoever the list still
		// names has left without a leave event. An empty server hibernates, so
		// the plugin's next snapshot may be far away.
		doc.connecting = 0;
		dropGonePlayers(
			doc,
			new Date(now.getTime() - SERVER_LIVE_POLL_SECONDS * 1000)
		);
	}

	const pluginList = pluginListFresh(doc, now);
	// A2S counts clients still connecting as players and SourceTV and MvM
	// robots as bots; only the plugin can tell them apart, so its numbers stay
	// while it reports.
	const connecting = pluginList ? doc.connecting : 0;
	doc.connecting = connecting;
	if (!pluginList) {
		doc.bots = info.map.startsWith("mvm_") ? 0 : info.bots;
	}
	doc.players = Math.max(0, info.players - info.bots - connecting);
	doc.stamps.counts = stamp;

	if (!pluginList && answer.players) {
		doc.playerList = answer.players
			.slice(0, SERVER_LIVE_MAX_PLAYERS)
			.map((p) => ({
				class: 0,
				joinedAt: new Date(now.getTime() - p.duration * 1000),
				name: p.name,
				score: p.score,
				steamId: "",
				stamp: null,
				team: 0,
			}));
		doc.stamps.list = stamp;
	}
	return doc;
}

/** The server did not answer this poll. */
export function applyA2sMiss(
	doc: LiveState,
	error: string,
	now: Date
): LiveState {
	doc.a2s = { ...doc.a2s, error, polledAt: now };
	doc.misses += 1;
	const pluginAlive = doc.plugin.at
		? pluginProvesLife(new Date(doc.plugin.at), now)
		: false;
	if (doc.online && doc.misses >= SERVER_LIVE_MAX_MISSES && !pluginAlive) {
		const stamp = a2sStamp(now);
		doc.online = false;
		doc.since = doc.lastSeenAt ?? now;
		doc.downSince = doc.since;
		// Down means nobody is playing: the next start reports players again.
		doc.playerList = [];
		doc.players = 0;
		doc.connecting = 0;
		doc.bots = 0;
		doc.stamps.list = stamp;
		doc.stamps.counts = stamp;
	}
	return doc;
}

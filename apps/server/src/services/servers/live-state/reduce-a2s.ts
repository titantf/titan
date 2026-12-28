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
import {
	a2sStamp,
	clearRound,
	namesMission,
	pluginListComplete,
	pluginListFresh,
	pluginProvesLife,
	pluginSilent,
} from "./state";
import type { LiveState } from "./types";

const latest = (a: Date | null, b: Date): Date =>
	a && new Date(a).getTime() > b.getTime() ? a : b;

/** Looks in a row that must count nobody before the people are gone. */
const EMPTY_LOOKS = 2;

const hasPeople = (doc: LiveState) =>
	doc.players > 0 || doc.connecting > 0 || doc.playerList.length > 0;

/** Round state that no longer belongs to what the server plays goes. */
function dropOldRound(
	doc: LiveState,
	map: string,
	lastAnswer: Date,
	now: Date
): void {
	if (map !== doc.map && doc.map !== "") {
		// New map seen by A2S first: the old map's round state is void. The
		// reset is stamped with the last answer that still showed the old map,
		// so the plugin's (later) events of the new map still apply.
		clearRound(doc, lastAnswer);
	} else if (
		doc.plugin.at &&
		doc.stamps.round?.source === "plugin" &&
		pluginSilent(doc, now)
	) {
		// The server runs, but its plugin reports nothing: the wave it named
		// last can be long over.
		clearRound(doc, doc.plugin.at);
	}
}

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
	const { info } = answer;
	const empty = info.players > info.bots ? 0 : (doc.a2s.empty ?? 0) + 1;
	doc.a2s = {
		answeredAt: now,
		empty,
		error: "",
		polledAt: now,
		rttMs: answer.rttMs,
	};
	doc.misses = 0;
	doc.lastSeenAt = latest(doc.lastSeenAt, now);
	if (!doc.online) {
		doc.online = true;
		doc.since = now;
	}
	// The plugin named the map; A2S has its mission there, which is no new map.
	const map = namesMission(info.map, doc.map, doc.mission) ? doc.map : info.map;
	dropOldRound(doc, map, lastAnswer ?? now, now);
	doc.hostname = info.name;
	doc.map = map;
	if (answer.nextMap !== undefined) {
		doc.nextMap = answer.nextMap;
	}
	doc.slots = info.maxPlayers;
	doc.locked = info.locked;
	doc.gameVersion = info.version;
	doc.stamps.info = stamp;

	if (empty >= EMPTY_LOOKS) {
		doc.listPartial = false; // nobody is there, so nobody is missing
	}
	if (empty > 0 && empty < EMPTY_LOOKS && hasPeople(doc)) {
		// A full server can count nobody for a moment while it changes map. One
		// such answer would free every seat for the queue (#2202), so the people
		// stay until the next look says the same.
		return doc;
	}

	const pluginList = pluginListFresh(doc, now);
	// Our own target on the server is a real player to A2S, but nobody who
	// plays (#1950). Only the plugin knows about it.
	const hidden = pluginList ? (doc.hidden ?? 0) : 0;
	const people = Math.max(0, info.players - info.bots - hidden);
	if (people === 0) {
		// Not even a client that is still connecting: whoever the list still
		// names has left without a leave event. An empty server hibernates, so
		// the plugin's next snapshot may be far away.
		doc.connecting = 0;
		dropGonePlayers(
			doc,
			new Date(now.getTime() - SERVER_LIVE_POLL_SECONDS * 1000)
		);
	}

	// A2S counts clients still connecting as players and SourceTV and MvM
	// robots as bots; only the plugin can tell them apart, so its numbers stay
	// while it reports.
	if (!pluginList) {
		doc.connecting = 0;
		doc.bots = info.map.startsWith("mvm_") ? 0 : info.bots;
	}
	if (pluginListComplete(doc, now)) {
		// Its count of those still connecting is as old as its last snapshot.
		// Its list is not (joins and leaves come at once), so whoever the engine
		// counts beyond the list is still connecting (#1901).
		doc.connecting = Math.max(0, people - doc.playerList.length);
	}
	doc.players = Math.max(0, people - doc.connecting);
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
		doc.listPartial = true;
		doc.players = 0;
		doc.connecting = 0;
		doc.hidden = 0;
		doc.bots = 0;
		doc.stamps.list = stamp;
		doc.stamps.counts = stamp;
		// It may come back with another mission, or on the first wave.
		clearRound(doc, doc.since);
	}
	return doc;
}

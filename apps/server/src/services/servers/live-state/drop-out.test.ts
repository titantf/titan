// A server that drops out and comes back: a crash, a lost connection to the
// API, a restart. No old wave or mission, and nobody missing from the count.
import { describe, expect, test } from "bun:test";

import { mongoose } from "@hype/db";

import { ownSteamIds } from "./read";
import { applyA2sAnswer, applyA2sMiss } from "./reduce-a2s";
import { applyPluginChange } from "./reduce-plugin";
import { emptyLive } from "./state";
import { a2sInfo, heartbeatInput } from "./testing";
import type { LiveState, PluginChange } from "./types";

const T0 = new Date("2026-12-01T10:00:00Z").getTime();
const at = (s: number) => new Date(T0 + s * 1000);
const IDS = [1, 2, 3, 4, 5].map((n) => `7656119800000000${n}`);
const [FIRST = ""] = IDS;
const MAP = "mvm_rottenburg";
const NO_ROUND = { currentWave: 0, mission: "", status: "", totalWaves: 0 };
const WAVE_5 = {
	currentWave: 5,
	mission: "advanced",
	status: "In Wave",
	totalWaves: 6,
};

/** A plugin event taken at `s`; it arrives at once unless `arrives` says when. */
const plugin = (
	doc: LiveState,
	change: PluginChange,
	seq: number,
	s: number,
	arrives = s
) =>
	applyPluginChange(
		doc,
		change,
		{ at: at(s), install: "inst-1", seq, source: "plugin" },
		at(arrives)
	);
const snapshot = (
	round: Partial<typeof WAVE_5>,
	ids = IDS,
	uptimeS?: number
): PluginChange => ({
	kind: "snapshot",
	...heartbeatInput({
		...round,
		map: MAP,
		playerList: ids.map((steamId) => ({
			class: 1,
			sessionTime: 60,
			steamId,
			team: 2,
		})),
		players: ids.length,
		uptimeS,
	}),
});
const wave = (currentWave: number): PluginChange => ({
	currentWave,
	kind: "round",
	status: "In Wave",
	totalWaves: 6,
});
const update = (steamId: string): PluginChange => ({
	action: "update",
	class: 3,
	kind: "player",
	name: "Kiwi",
	score: 0,
	steamId,
	team: 2,
});
const counts = (doc: LiveState, players: number, s: number) =>
	applyA2sAnswer(
		doc,
		{
			info: a2sInfo({ map: MAP, players }),
			players: Array.from({ length: players }, () => ({
				duration: 60,
				name: "Anon",
				score: 0,
			})),
			rttMs: 12,
		},
		at(s)
	);

/** Five people in wave 5, seen by both sources at 0 s. */
const running = () => {
	const doc = emptyLive(new mongoose.Types.ObjectId());
	counts(doc, 5, 0);
	plugin(doc, snapshot(WAVE_5), 1, 0);
	return counts(doc, 5, 15);
};
/** The same server after three polls without an answer. */
const down = () => {
	const doc = running();
	for (const s of [30, 45, 60]) {
		applyA2sMiss(doc, "A2S timeout", at(s));
	}
	expect(doc.online).toBe(false);
	return doc;
};

describe("the wave of before", () => {
	test("is gone while the server is down and when it starts on the same map", () => {
		const doc = down();
		expect(doc).toMatchObject(NO_ROUND);
		counts(doc, 0, 90);
		expect(doc).toMatchObject({ ...NO_ROUND, map: MAP, online: true });
	});

	test("a wave that began during the outage still counts, one from before does not", () => {
		const doc = down();
		counts(doc, 5, 90);
		plugin(doc, wave(4), 2, 10, 91);
		expect(doc).toMatchObject(NO_ROUND);
		plugin(doc, wave(6), 3, 40, 92);
		expect(doc).toMatchObject({ currentWave: 6, status: "In Wave" });
	});

	test("goes when only the plugin is silent, and comes back with its next report", () => {
		const doc = running();
		counts(doc, 5, 345);
		expect(doc).toMatchObject(WAVE_5);
		counts(doc, 5, 375);
		expect(doc).toMatchObject({ ...NO_ROUND, online: true, players: 5 });
		plugin(doc, snapshot({ ...WAVE_5, currentWave: 6 }), 2, 400);
		counts(doc, 5, 405);
		expect(doc).toMatchObject({ currentWave: 6, mission: "advanced" });
	});
});

describe("the count of a list with gaps", () => {
	test("after an outage one player's event does not turn the others into joining", () => {
		const doc = down();
		counts(doc, 5, 75);
		expect(doc).toMatchObject({ connecting: 0, players: 5 });
		plugin(doc, update(FIRST), 2, 80);
		expect(doc.players).toBe(5);
		expect(ownSteamIds(doc, at(80))).toEqual({
			complete: false,
			steamIds: [FIRST],
		});
		counts(doc, 5, 90);
		expect(doc).toMatchObject({ connecting: 0, players: 5 });
		// The full list: from here a client beyond it is joining again.
		plugin(doc, snapshot(WAVE_5), 3, 95);
		counts(doc, 6, 105);
		expect(doc).toMatchObject({ connecting: 1, players: 5 });
		expect(ownSteamIds(doc, at(105)).complete).toBe(true);
	});

	test("after a long silence of the plugin its first event does not lower it", () => {
		const doc = running();
		counts(doc, 5, 600);
		plugin(doc, update(FIRST), 2, 605);
		expect(doc.players).toBe(5);
	});

	test("a restart that lost everybody starts a full list again", () => {
		const doc = down();
		counts(doc, 0, 75);
		counts(doc, 0, 90);
		plugin(doc, update(FIRST), 2, 95);
		counts(doc, 2, 105);
		expect(doc).toMatchObject({ connecting: 1, players: 1 });
	});
});

describe("the time on the map", () => {
	test("starts again with the server process, not with a later snapshot", () => {
		const doc = running();
		doc.mapSince = at(-3000);
		plugin(doc, snapshot({}, IDS, 9000), 2, 20);
		expect(doc.mapSince).toEqual(at(-3000));
		plugin(doc, snapshot({}, [], 70), 3, 200);
		expect(doc.mapSince).toEqual(at(130));
		plugin(doc, snapshot({}, [], 370), 4, 500);
		expect(doc.mapSince).toEqual(at(130));
	});
});

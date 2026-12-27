// The seat count next to the player list (#1901): who is playing and who is
// still loading, from the engine's count and the plugin's list.
import { describe, expect, test } from "bun:test";

import { mongoose } from "@hype/db";

import { applyA2sAnswer, applyA2sMiss } from "./reduce-a2s";
import { applyPluginChange } from "./reduce-plugin";
import { emptyLive } from "./state";
import { a2sInfo, heartbeatInput } from "./testing";
import type { LiveState, PluginChange, Stamp } from "./types";

const T0 = new Date("2026-12-01T10:00:00Z").getTime();
const at = (s: number) => new Date(T0 + s * 1000);
const IDS = [1, 2, 3, 4, 5].map((n) => `7656119800000000${n}`);
const NEWCOMER = "76561198000000006";

const plugin = (doc: LiveState, change: PluginChange, seq: number, s: number) =>
	applyPluginChange(
		doc,
		change,
		{ at: at(s), install: "inst-1", seq, source: "plugin" } satisfies Stamp,
		at(s)
	);
const engineCounts = (doc: LiveState, players: number, s: number) =>
	applyA2sAnswer(
		doc,
		{ info: a2sInfo({ players }), players: null, rttMs: 12 },
		at(s)
	);
const snapshot = (connecting: number): PluginChange => ({
	kind: "snapshot",
	...heartbeatInput({
		connecting,
		playerList: IDS.map((steamId) => ({
			class: 1,
			sessionTime: 60,
			steamId,
			team: 2,
		})),
		players: IDS.length,
	}),
});
const join = (action: "join" | "leave", steamId: string): PluginChange => ({
	action,
	class: 1,
	kind: "player",
	name: "New",
	score: 0,
	steamId,
	team: 2,
});

describe("seat count", () => {
	test("someone who is still loading is joining, not playing", () => {
		const doc = emptyLive(new mongoose.Types.ObjectId());
		plugin(doc, snapshot(0), 1, 0);
		engineCounts(doc, 6, 15);
		expect(doc).toMatchObject({ connecting: 1, players: 5 });
	});

	test("once in the game they count at the next poll, whatever the last snapshot said", () => {
		const doc = emptyLive(new mongoose.Types.ObjectId());
		plugin(doc, snapshot(1), 1, 0);
		plugin(doc, join("join", NEWCOMER), 2, 10);
		engineCounts(doc, 6, 15);
		expect(doc).toMatchObject({ connecting: 0, players: 6 });
		plugin(doc, join("leave", NEWCOMER), 3, 20);
		engineCounts(doc, 5, 30);
		expect(doc).toMatchObject({ connecting: 0, players: 5 });
	});

	test("a list that may miss somebody does not lower the count", () => {
		const doc = emptyLive(new mongoose.Types.ObjectId());
		plugin(doc, join("join", NEWCOMER), 1, 10);
		engineCounts(doc, 3, 15);
		expect(doc).toMatchObject({ connecting: 0, players: 3 });
	});
});

describe("nobody there for a moment (#2202)", () => {
	const full = () => {
		const doc = emptyLive(new mongoose.Types.ObjectId());
		plugin(doc, snapshot(0), 1, 0);
		return engineCounts(doc, 6, 15);
	};

	test("one count of nobody during a map change frees no seat", () => {
		const doc = full();
		engineCounts(doc, 0, 30);
		expect(doc).toMatchObject({ connecting: 1, players: 5 });
		expect(doc.playerList).toHaveLength(5);
		engineCounts(doc, 6, 45);
		expect(doc).toMatchObject({ connecting: 1, players: 5 });
		// The next one is the first again.
		engineCounts(doc, 0, 60);
		expect(doc.players).toBe(5);
	});

	test("two in a row do, also with a missed look between them", () => {
		const doc = full();
		engineCounts(doc, 0, 30);
		applyA2sMiss(doc, "A2S timeout", at(45));
		engineCounts(doc, 0, 60);
		expect(doc).toMatchObject({ connecting: 0, playerList: [], players: 0 });
	});

	test("whoever left with a leave event is gone at once", () => {
		const doc = full();
		engineCounts(doc, 5, 20);
		for (const [n, steamId] of IDS.entries()) {
			plugin(doc, join("leave", steamId), 2 + n, 25);
		}
		expect(doc).toMatchObject({ connecting: 0, players: 0 });
		engineCounts(doc, 0, 30);
		expect(doc).toMatchObject({ connecting: 0, players: 0 });
	});

	test("a server without the plugin waits for the second look too", () => {
		const doc = engineCounts(emptyLive(new mongoose.Types.ObjectId()), 12, 0);
		engineCounts(doc, 0, 15);
		expect(doc.players).toBe(12);
		engineCounts(doc, 0, 30);
		expect(doc.players).toBe(0);
	});
});

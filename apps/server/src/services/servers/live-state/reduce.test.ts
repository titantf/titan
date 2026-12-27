// Pure rules of the live server state: A2S liveness, plugin events, order
// keys (out-of-order and duplicate events) and the reconcile snapshot.
import { describe, expect, test } from "bun:test";

import { mongoose } from "@hype/db";

import { applyA2sAnswer, applyA2sMiss } from "./reduce-a2s";
import { applyPluginChange } from "./reduce-plugin";
import { awayMs, emptyLive, isLive, visibleDigest } from "./state";
import { a2sInfo, heartbeatInput } from "./testing";
import type { LiveState, PluginChange, Stamp } from "./types";

const T0 = new Date("2026-12-01T10:00:00Z").getTime();
const at = (s: number) => new Date(T0 + s * 1000);
const A = "76561198000000001";
const B = "76561198000000002";
const C = "76561198000000003";

const fresh = () => emptyLive(new mongoose.Types.ObjectId());
const mark = (seq: number, s = seq, install = "inst-1"): Stamp => ({
	at: at(s),
	install,
	seq,
	source: "plugin",
});
const answer = (overrides = {}) => ({
	info: a2sInfo(overrides),
	players: null,
	rttMs: 12,
});
const player = (
	action: "join" | "update" | "leave",
	steamId: string,
	extra: Partial<{
		afk: boolean;
		class: number;
		name: string;
		team: number;
	}> = {}
): PluginChange => ({
	action,
	class: 0,
	kind: "player",
	name: `P${steamId.slice(-1)}`,
	score: 0,
	steamId,
	team: 0,
	...extra,
});
const apply = (doc: LiveState, change: PluginChange, m: Stamp, nowS = 0) =>
	applyPluginChange(doc, change, m, at(nowS));
const listed = (doc: LiveState) => doc.playerList.map((p) => p.steamId).sort();

describe("A2S liveness", () => {
	test("online at the first answer; offline after 3 misses in a row; back online at once", () => {
		const doc = applyA2sAnswer(fresh(), answer({ players: 6, bots: 1 }), at(0));
		expect(doc).toMatchObject({
			misses: 0,
			online: true,
			players: 5,
			slots: 24,
		});
		expect(doc.since).toEqual(at(0));
		expect(doc.a2s.rttMs).toBe(12);

		applyA2sMiss(doc, "A2S timeout", at(15));
		applyA2sMiss(doc, "A2S timeout", at(30));
		expect(doc.online).toBe(true);
		expect(doc.misses).toBe(2);
		applyA2sMiss(doc, "A2S timeout", at(45));
		expect(doc.online).toBe(false);
		// Went down after its last answer.
		expect(doc.since).toEqual(at(0));
		expect(doc.players).toBe(0);
		expect(doc.a2s.error).toBe("A2S timeout");

		applyA2sAnswer(doc, answer(), at(60));
		expect(doc.online).toBe(true);
		expect(doc.since).toEqual(at(60));
		expect(doc.misses).toBe(0);
	});

	test("how long a server was away: while down and just after it came back", () => {
		const doc = applyA2sAnswer(fresh(), answer(), at(0));
		expect(awayMs(fresh(), at(0))).toBe(0);
		expect(awayMs(doc, at(10))).toBe(0);
		for (const s of [15, 30, 45]) {
			applyA2sMiss(doc, "x", at(s));
		}
		expect(doc.downSince).toEqual(at(0));
		expect(awayMs(doc, at(400))).toBe(400_000);
		applyA2sAnswer(doc, answer(), at(600));
		expect(awayMs(doc, at(610))).toBe(600_000);
		expect(awayMs(doc, at(600 + 121))).toBe(0);
	});

	test("an answer between misses resets the count", () => {
		const doc = applyA2sAnswer(fresh(), answer(), at(0));
		applyA2sMiss(doc, "x", at(15));
		applyA2sMiss(doc, "x", at(30));
		applyA2sAnswer(doc, answer(), at(45));
		applyA2sMiss(doc, "x", at(60));
		applyA2sMiss(doc, "x", at(75));
		expect(doc.online).toBe(true);
	});

	test("a recent plugin event keeps a server whose UDP is blocked online", () => {
		const doc = applyA2sAnswer(fresh(), answer(), at(0));
		apply(
			doc,
			{ currentWave: 0, kind: "round", status: "In Round", totalWaves: 0 },
			mark(1, 40),
			40
		);
		for (const s of [15, 30, 45]) {
			applyA2sMiss(doc, "x", at(s));
		}
		expect(doc.online).toBe(true);
		applyA2sMiss(doc, "x", at(90));
		expect(doc.online).toBe(false);
	});

	test("readers: the poller's verdict while it runs, else plugin data younger than 180 s", () => {
		const doc = applyA2sAnswer(fresh(), answer(), at(0));
		expect(isLive(doc, at(30))).toBe(true);
		doc.online = false;
		expect(isLive(doc, at(30))).toBe(false);
		const pluginOnly = apply(
			fresh(),
			{ kind: "snapshot", ...heartbeatInput() },
			mark(1, 0),
			0
		);
		expect(isLive(pluginOnly, at(170))).toBe(true);
		expect(isLive(pluginOnly, at(190))).toBe(false);
	});

	test("A2S lists players by name only while the plugin has not listed them recently", () => {
		const doc = applyA2sAnswer(
			fresh(),
			{
				...answer({ players: 2 }),
				players: [{ duration: 60, name: "Anon", score: 3 }],
			},
			at(0)
		);
		expect(doc.playerList).toMatchObject([{ name: "Anon", steamId: "" }]);
		expect(doc.stamps.list?.source).toBe("a2s");
		apply(doc, player("join", A), mark(1, 10), 10);
		expect(listed(doc)).toEqual([A]);
		applyA2sAnswer(
			doc,
			{ ...answer(), players: [{ duration: 5, name: "Anon", score: 0 }] },
			at(20)
		);
		expect(listed(doc)).toEqual([A]);
	});

	test("A2S counts nobody: players whose leave never came are dropped, one who just joined stays", () => {
		const doc = applyA2sAnswer(fresh(), answer({ players: 1 }), at(0));
		apply(doc, player("join", A), mark(1, 1), 1);
		// Still counted (A, or anyone else): the plugin's list stands.
		applyA2sAnswer(doc, answer({ players: 1 }), at(30));
		expect(listed(doc)).toEqual([A]);
		// A crashed out; B joined as the server answered the second time.
		applyA2sAnswer(doc, answer({ bots: 1, players: 1 }), at(45));
		expect(listed(doc)).toEqual([A]);
		apply(doc, player("join", B), mark(2, 59), 59);
		applyA2sAnswer(doc, answer({ bots: 1, players: 1 }), at(60));
		expect(listed(doc)).toEqual([B]);
		// The same event delivered again does not bring A back, a new one does.
		apply(doc, player("join", A), mark(1, 1), 61);
		expect(listed(doc)).toEqual([B]);
		apply(doc, player("join", A), mark(3, 62), 62);
		expect(listed(doc)).toEqual([A, B]);
	});

	test("A2S sees a new map first: the old round state is void, the plugin's map event still applies", () => {
		const doc = applyA2sAnswer(
			fresh(),
			answer({ map: "mvm_rottenburg" }),
			at(0)
		);
		apply(
			doc,
			{ currentWave: 3, kind: "round", status: "In Wave", totalWaves: 7 },
			mark(1, 5),
			5
		);
		applyA2sAnswer(doc, answer({ map: "mvm_coaltown" }), at(15));
		expect(doc).toMatchObject({
			currentWave: 0,
			map: "mvm_coaltown",
			status: "",
		});
		apply(
			doc,
			{
				gameVersion: "1",
				hostname: "H",
				kind: "map",
				locked: false,
				map: "mvm_coaltown",
				mission: "advanced",
				pluginVersion: "2.0",
				slots: 6,
				smVersion: "1.12",
				totalWaves: 5,
			},
			mark(2, 10),
			16
		);
		expect(doc).toMatchObject({
			mission: "advanced",
			pluginVersion: "2.0",
			totalWaves: 5,
		});
		expect(doc.stamps.round?.source).toBe("plugin");
		// A2S answered 1 s ago: its slots stay.
		expect(doc.slots).toBe(24);
	});
});

describe("plugin events", () => {
	test("join, team/class update and leave", () => {
		const doc = fresh();
		apply(doc, player("join", A), mark(1));
		apply(doc, player("join", B), mark(2));
		apply(doc, player("update", A, { class: 5, team: 2 }), mark(3));
		expect(doc.playerList.find((p) => p.steamId === A)).toMatchObject({
			class: 5,
			joinedAt: at(1),
			team: 2,
		});
		expect(doc.players).toBe(2);
		apply(doc, player("leave", B), mark(4));
		expect(listed(doc)).toEqual([A]);
		expect(doc.players).toBe(1);
		expect(doc.plugin.type).toBe("server.player");
	});

	test("round and wave", () => {
		const doc = fresh();
		apply(
			doc,
			{ currentWave: 1, kind: "round", status: "In Wave", totalWaves: 6 },
			mark(1)
		);
		apply(
			doc,
			{ currentWave: 2, kind: "round", status: "Setup", totalWaves: 6 },
			mark(2)
		);
		expect(doc).toMatchObject({
			currentWave: 2,
			status: "Setup",
			totalWaves: 6,
		});
		// An older round event (late delivery) never rolls the wave back.
		apply(
			doc,
			{ currentWave: 1, kind: "round", status: "In Wave", totalWaves: 6 },
			mark(1)
		);
		expect(doc).toMatchObject({ currentWave: 2, status: "Setup" });
	});

	test("out of order: a late join never re-adds a player who left; a late update never undoes a newer one", () => {
		const doc = fresh();
		apply(doc, player("leave", A), mark(10));
		apply(doc, player("join", A), mark(8));
		expect(listed(doc)).toEqual([]);
		apply(doc, player("join", A), mark(12));
		expect(listed(doc)).toEqual([A]);
		apply(doc, player("update", A, { class: 9 }), mark(14));
		apply(doc, player("update", A, { class: 1 }), mark(13));
		expect(doc.playerList[0]?.class).toBe(9);
	});

	test("duplicates: the same event twice changes nothing the second time", () => {
		const doc = fresh();
		apply(doc, player("join", A), mark(1));
		const before = visibleDigest(doc);
		apply(doc, player("join", A, { name: "Renamed" }), mark(1));
		expect(visibleDigest(doc)).toBe(before);
	});

	test("events of another install (plugin reinstalled) are ordered by time", () => {
		const doc = fresh();
		apply(doc, player("join", A), mark(50, 100, "old"));
		apply(doc, player("leave", A), mark(3, 90, "new"));
		expect(listed(doc)).toEqual([A]);
		apply(doc, player("leave", A), mark(4, 110, "new"));
		expect(listed(doc)).toEqual([]);
	});

	test("an update without a known join lists the player (lost join)", () => {
		const doc = apply(fresh(), player("update", C, { team: 3 }), mark(1));
		expect(doc.playerList).toMatchObject([{ steamId: C, team: 3 }]);
	});
});

describe("AFK players (#200)", () => {
	const afkOf = (doc: LiveState) =>
		doc.playerList.find((p) => p.steamId === A)?.afk;
	const snapshot = (afk?: boolean): PluginChange => ({
		kind: "snapshot",
		...heartbeatInput({
			playerList: [
				{
					...(afk === undefined ? {} : { afk }),
					class: 3,
					sessionTime: 60,
					steamId: A,
					team: 2,
				},
			],
			players: 1,
		}),
	});

	test("going AFK and coming back both reach the readers", () => {
		const doc = fresh();
		apply(doc, player("join", A), mark(1));
		const active = visibleDigest(doc);
		apply(doc, player("update", A, { afk: true }), mark(2));
		expect(afkOf(doc)).toBe(true);
		expect(visibleDigest(doc)).not.toBe(active);
		apply(doc, player("update", A, { afk: false }), mark(3));
		expect(afkOf(doc)).toBe(false);
		expect(visibleDigest(doc)).toBe(active);
	});

	test("a late older event never makes a player who came back AFK again", () => {
		const doc = fresh();
		apply(doc, player("join", A), mark(1));
		apply(doc, player("update", A, { afk: false }), mark(5));
		apply(doc, player("update", A, { afk: true }), mark(4));
		expect(afkOf(doc)).toBe(false);
	});

	test("the snapshot carries it; an older plugin without it means not AFK", () => {
		const doc = fresh();
		apply(doc, snapshot(true), mark(1));
		expect(afkOf(doc)).toBe(true);
		apply(doc, snapshot(), mark(2));
		expect(afkOf(doc)).toBe(false);
		apply(doc, snapshot(true), mark(3));
		expect(afkOf(doc)).toBe(true);
		apply(doc, player("update", A), mark(4));
		expect(afkOf(doc)).toBe(false);
	});
});

describe("reserved slots (#1479)", () => {
	const snapshot = (reserved?: number): PluginChange => ({
		kind: "snapshot",
		...heartbeatInput(reserved === undefined ? {} : { reserved }),
	});

	test("a snapshot sets them while A2S is fresh, and readers see the change", () => {
		const doc = applyA2sAnswer(fresh(), answer(), at(0));
		const before = visibleDigest(doc);
		apply(doc, snapshot(2), mark(1, 5), 5);
		expect(doc.reserved).toBe(2);
		expect(visibleDigest(doc)).not.toBe(before);
	});

	test("an older snapshot changes nothing; a plugin without them means none", () => {
		const doc = fresh();
		apply(doc, snapshot(2), mark(5), 5);
		apply(doc, snapshot(1), mark(4), 5);
		expect(doc.reserved).toBe(2);
		apply(doc, snapshot(), mark(6), 6);
		expect(doc.reserved).toBe(0);
	});

	test("a map start brings the number of the new map", () => {
		const doc = fresh();
		apply(doc, snapshot(2), mark(1), 1);
		apply(
			doc,
			{
				gameVersion: "",
				hostname: "",
				kind: "map",
				locked: false,
				map: "mvm_decoy",
				mission: "",
				pluginVersion: "",
				reserved: 1,
				slots: 10,
				smVersion: "",
				totalWaves: 6,
			},
			mark(2),
			2
		);
		expect(doc).toMatchObject({ map: "mvm_decoy", reserved: 1 });
	});
});

describe("our own target is no player (#1950)", () => {
	const snapshot = (hidden?: number): PluginChange => ({
		kind: "snapshot",
		...heartbeatInput({
			playerList: [],
			players: 0,
			...(hidden === undefined ? {} : { hidden }),
		}),
	});

	test("A2S sees it as a player, the website does not", () => {
		const doc = applyA2sAnswer(fresh(), answer({ players: 1 }), at(0));
		expect(doc.players).toBe(1);
		apply(doc, snapshot(1), mark(1, 5), 5);
		applyA2sAnswer(doc, answer({ players: 1 }), at(15));
		expect(doc).toMatchObject({ hidden: 1, players: 0 });
		applyA2sAnswer(doc, answer({ players: 4 }), at(20));
		// The list names nobody yet: the three others are still joining.
		expect(doc).toMatchObject({ connecting: 3, players: 0 });
	});

	test("it leaves: the next snapshot counts everybody again", () => {
		const doc = applyA2sAnswer(fresh(), answer({ players: 3 }), at(0));
		apply(doc, snapshot(1), mark(1, 5), 5);
		apply(doc, snapshot(), mark(2, 10), 10);
		applyA2sAnswer(doc, answer({ players: 3 }), at(15));
		expect(doc).toMatchObject({ connecting: 3, hidden: 0, players: 0 });
	});

	test("without a fresh plugin, or with the server down, nobody is left out", () => {
		const doc = applyA2sAnswer(fresh(), answer({ players: 2 }), at(0));
		apply(doc, snapshot(1), mark(1, 5), 5);
		applyA2sAnswer(doc, answer({ players: 2 }), at(3600));
		expect(doc.players).toBe(2);
		for (const s of [7200, 7215, 7230]) {
			applyA2sMiss(doc, "A2S timeout", at(s));
		}
		expect(doc).toMatchObject({ hidden: 0, online: false });
	});
});

describe("reconcile snapshot", () => {
	const snapshot = (steamIds: string[]): PluginChange => ({
		kind: "snapshot",
		...heartbeatInput({
			map: "pl_upward",
			playerList: steamIds.map((steamId) => ({
				class: 3,
				sessionTime: 120,
				steamId,
				team: 2,
			})),
			players: steamIds.length,
			status: "In Round",
		}),
	});

	test("fixes a missed leave and lists a missed join", () => {
		const doc = fresh();
		apply(doc, player("join", A), mark(1));
		apply(doc, player("join", B), mark(2));
		// B's leave was lost; C's join was lost.
		apply(doc, snapshot([A, C]), mark(5));
		expect(listed(doc)).toEqual([A, C]);
		expect(doc.playerList.find((p) => p.steamId === C)?.joinedAt).toEqual(
			at(5 - 120)
		);
		// A keeps its join time.
		expect(doc.playerList.find((p) => p.steamId === A)?.joinedAt).toEqual(
			at(1)
		);
		expect(doc.status).toBe("In Round");
	});

	test("never removes a player who joined after it, never re-adds one who left after it", () => {
		const doc = fresh();
		apply(doc, player("join", A), mark(1));
		apply(doc, player("join", B), mark(7));
		apply(doc, player("leave", A), mark(8));
		// Taken at seq 6 (before B joined and A left), delivered late.
		apply(doc, snapshot([A]), mark(6));
		expect(listed(doc)).toEqual([B]);
	});
});

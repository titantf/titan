// The number of bots on a server that answers A2S while its plugin reports (#4919).
import { describe, expect, test } from "bun:test";

import { mongoose } from "@hype/db";

import { applyA2sAnswer } from "./reduce-a2s";
import { applyPluginChange } from "./reduce-plugin";
import { emptyLive } from "./state";
import { a2sInfo, heartbeatInput } from "./testing";
import type { LiveState } from "./types";

const T0 = new Date("2026-12-01T10:00:00Z").getTime();
const at = (s: number) => new Date(T0 + s * 1000);
const A = "76561198000000001";

const fresh = () => emptyLive(new mongoose.Types.ObjectId());
const look = (
	doc: LiveState,
	info: { bots: number; map?: string; players: number },
	s: number
) =>
	applyA2sAnswer(doc, { info: a2sInfo(info), players: null, rttMs: 12 }, at(s));
/** A snapshot of the plugin with one player and `bots` bots. */
const snapshot = (doc: LiveState, bots: number, seq: number) =>
	applyPluginChange(
		doc,
		{
			kind: "snapshot",
			...heartbeatInput({
				bots,
				playerList: [{ class: 3, sessionTime: 60, steamId: A, team: 2 }],
				players: 1,
			}),
		},
		{ at: at(seq), install: "inst-1", seq, source: "plugin" },
		at(seq)
	);

describe("bots of a server (#4919)", () => {
	test("the plugin's number is shown while A2S answers too", () => {
		const doc = look(fresh(), { bots: 0, players: 1 }, 0);
		snapshot(doc, 0, 1);
		look(doc, { bots: 9, players: 10 }, 15);
		snapshot(doc, 9, 20);
		expect(doc).toMatchObject({ bots: 9, players: 1 });
		look(doc, { bots: 9, players: 10 }, 30);
		expect(doc).toMatchObject({ bots: 9, connecting: 0, players: 1 });
		// The bots leave: the number does not stay either.
		snapshot(doc, 0, 40);
		expect(doc).toMatchObject({ bots: 0, players: 1 });
	});

	test("an older snapshot that comes late changes nothing", () => {
		const doc = look(fresh(), { bots: 9, players: 10 }, 0);
		snapshot(doc, 9, 20);
		snapshot(doc, 4, 10);
		expect(doc.bots).toBe(9);
	});

	test("MvM robots, which A2S counts as bots, are none", () => {
		const doc = fresh();
		look(doc, { bots: 22, map: "pl_upward", players: 23 }, 0);
		snapshot(doc, 0, 5);
		look(doc, { bots: 22, map: "pl_upward", players: 23 }, 15);
		expect(doc).toMatchObject({ bots: 0, players: 1 });
	});

	test("without a plugin that reports, A2S gives the number", () => {
		const doc = look(fresh(), { bots: 3, players: 4 }, 0);
		expect(doc).toMatchObject({ bots: 3, players: 1 });
	});
});

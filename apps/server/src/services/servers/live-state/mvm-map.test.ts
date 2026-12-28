// The map of an MvM server: A2S has its mission there, the plugin the map.
import { describe, expect, test } from "bun:test";

import { mongoose } from "@hype/db";

import { applyA2sAnswer } from "./reduce-a2s";
import { applyPluginChange } from "./reduce-plugin";
import { emptyLive, namesMission } from "./state";
import { a2sInfo, heartbeatInput } from "./testing";
import type { LiveState } from "./types";

const T0 = new Date("2026-12-01T10:00:00Z").getTime();
const at = (s: number) => new Date(T0 + s * 1000);
const fresh = () => emptyLive(new mongoose.Types.ObjectId());

describe("A2S names an MvM server's mission, not its map", () => {
	const HEIGHTS = "mvm_sky_scrape_rc1_exp_high_hei";
	/** The plugin's snapshot of second `s`, which came in at `came`. */
	const report = (
		doc: LiveState,
		map: string,
		mission: string,
		s: number,
		came = s
	) =>
		applyPluginChange(
			doc,
			{
				kind: "snapshot",
				...heartbeatInput({
					currentWave: 2,
					map,
					mission,
					status: "In Wave",
					totalWaves: 6,
				}),
			},
			{ at: at(s), install: "inst-1", seq: s, source: "plugin" },
			at(came)
		);
	const see = (doc: LiveState, map: string, s: number) =>
		applyA2sAnswer(
			doc,
			{ info: a2sInfo({ map }), players: null, rttMs: 12 },
			at(s)
		);

	test("what is the mission of a map, and what is another map", () => {
		const map = "mvm_sky_scrape_rc1";
		expect(namesMission(HEIGHTS, map, "exp_high_heights")).toBe(true);
		expect(namesMission("mvm_decoy_adv_ambush", "mvm_decoy", "")).toBe(true);
		expect(namesMission("666_nightmare", "koth_king", "666_nightmare")).toBe(
			true
		);
		expect(namesMission(map, map, "")).toBe(false);
		expect(namesMission("mvm_decoy", "mvm_coaltown", "")).toBe(false);
		expect(namesMission("koth_king_v2", "koth_king", "")).toBe(false);
		expect(namesMission("mvm_decoy", "", "")).toBe(false);
	});

	test("the plugin's map takes its place and stays, with the wave", () => {
		const doc = see(fresh(), HEIGHTS, 0);
		expect(doc.map).toBe(HEIGHTS);
		report(doc, "mvm_sky_scrape_rc1", "exp_high_heights", 1);
		see(doc, HEIGHTS, 15);
		const now = {
			currentWave: 2,
			map: "mvm_sky_scrape_rc1",
			mission: "exp_high_heights",
			status: "In Wave",
		};
		expect(doc).toMatchObject(now);
		// Another mission on it is the same map; the snapshot with it follows.
		see(doc, "mvm_sky_scrape_rc1_int_low", 30);
		expect(doc.map).toBe(now.map);
	});

	test("another map is seen, one whose name starts the same too", () => {
		const doc = see(fresh(), "mvm_coaltown", 0);
		report(doc, "mvm_coaltown", "", 1);
		see(doc, "mvm_coaltown_event", 15);
		report(doc, "mvm_coaltown_event", "", 16);
		see(doc, "mvm_coaltown_event", 30);
		expect(doc.map).toBe("mvm_coaltown_event");
		see(doc, "pl_upward", 45);
		expect(doc).toMatchObject({ currentWave: 0, map: "pl_upward" });
		// An old report of the MvM map changes nothing.
		report(doc, "mvm_coaltown_event", "", 40, 46);
		expect(doc.map).toBe("pl_upward");
	});
});

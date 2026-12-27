import { describe, expect, test } from "bun:test";

import {
	INTERESTED_NEEDED,
	interestedInputSchema,
	interestedKey,
	parseInterested,
} from "./interested";
import { playlistKey, playlistOwnName } from "./playlists";

const SERVER_ID = "0123456789abcdef01234567";

describe("interested targets", () => {
	test("a target reads back from its string", () => {
		for (const target of [
			{ kind: "server", serverId: SERVER_ID },
			{ kind: "mode", playlist: "mvm-x1000" },
			{ kind: "mission", map: "mvm_decoy", mission: "mvm_decoy_advanced2" },
			{ kind: "record", map: "mvm_decoy", mission: "mvm_decoy_advanced2" },
			{ kind: "map", map: "pl_upward" },
			{ contractId: SERVER_ID, kind: "contract" },
		] as const) {
			expect(parseInterested(interestedKey(target))).toEqual(target);
		}
	});

	test("a mission is one target however its map is written", () => {
		expect(
			interestedKey({ kind: "mission", map: "MvM_Decoy", mission: "Mission1" })
		).toBe("mission:mvm_decoy/mission1");
	});

	test("anything else is refused", () => {
		for (const target of [
			"",
			"server:1",
			"mode:",
			"mode:-x1000",
			"mission:mvm_decoy",
			"mission:mvm_decoy/../x",
			"map:",
			"map:../x",
			"record:mvm_decoy",
			"contract:7",
			`mode:${"a".repeat(300)}`,
		]) {
			expect(interestedInputSchema.safeParse({ target }).success).toBe(false);
		}
	});

	test("the notice waits for as many players as a game needs", () => {
		expect(INTERESTED_NEEDED).toBe(5);
	});
});

describe("playlist names", () => {
	test("copies of a server share one playlist", () => {
		expect(playlistOwnName("[HK] MvM x1000 #2")).toBe("MvM x1000");
		expect(playlistKey("MvM x1000")).toBe("mvm-x1000");
		expect(playlistKey("[SG] Dustbowl!")).toBe("sg-dustbowl");
	});
});

// The account card's line about where TF2 is (#758, #1319).
import { describe, expect, test } from "bun:test";

import { type CurrentGame, gameLine } from "./current-game";
import { mockServers } from "./mock-servers";

const [first] = mockServers;
const ours = {
	address: first?.address ?? "",
	country: "SG",
	server: "Titan SEA #1",
};
const game = (over: Partial<CurrentGame>): CurrentGame => ({
	address: null,
	map: null,
	name: null,
	state: "server",
	...over,
});

describe("gameLine", () => {
	test("any other server: its own name and map, without a site page", () => {
		expect(
			gameLine(
				game({
					address: "198.51.100.7:27015",
					map: "cp_dustbowl",
					name: "Dustbowl All Day",
				}),
				null,
				mockServers
			)
		).toEqual({ map: "cp_dustbowl", server: "Dustbowl All Day" });
	});

	test("a server that doesn't answer shows its address", () => {
		expect(
			gameLine(game({ address: "198.51.100.7:27015" }), null, mockServers)
		).toEqual({ server: "198.51.100.7:27015" });
	});

	test("one of ours has its map's title and its page", () => {
		const line = { serverId: first?.serverId ?? "", server: ours.server };
		const at = { address: ours.address, name: ours.server };
		expect(
			gameLine(game({ ...at, map: "mvm_coaltown" }), null, mockServers)
		).toEqual({ ...line, map: "Coal Town" });
		// Changed since the list was read.
		expect(
			gameLine(game({ ...at, map: "mvm_decoy" }), null, mockServers)
		).toEqual({ ...line, map: "mvm_decoy" });
	});

	test("the menus and an unknown place say so, whatever was told before", () => {
		expect(gameLine(game({ state: "menu" }), ours, mockServers)?.text).toBe(
			"In TF2's menus, not on a server"
		);
		expect(gameLine(game({ state: "unknown" }), ours, mockServers)?.text).toBe(
			"TF2 is open. Steam doesn't show which server you're on."
		);
		expect(gameLine(game({}), null, mockServers)?.text).toBe(
			"On a server. Steam doesn't show which one."
		);
	});

	test("TF2 closed here: the game session titan.tf told about, or nothing", () => {
		expect(gameLine(undefined, ours, mockServers)).toEqual({
			map: "Coal Town",
			server: `[SG] ${ours.server}`,
			serverId: first?.serverId ?? "",
		});
		expect(gameLine(undefined, null, mockServers)).toBeNull();
	});
});

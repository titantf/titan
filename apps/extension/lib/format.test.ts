import { describe, expect, test } from "bun:test";

import { seatsText, serverLine } from "./format";
import type { ServerView } from "./types";

const server = (
	region: string,
	state: Partial<NonNullable<ServerView["state"]>> = {}
): ServerView => ({
	address: "192.0.2.1:27015",
	alias: "",
	connectUrl: "steam://connect/192.0.2.1:27015",
	live: true,
	region,
	serverId: region,
	state: {
		hostname: "MvM x1000",
		locked: false,
		map: "mvm_x",
		mapName: "X",
		players: 1,
		slots: 10,
		...state,
	},
});

describe("a server row", () => {
	test("two servers of one name read differently", () => {
		expect(serverLine(server("EU"))).toBe("EU · X");
		expect(serverLine(server("SEA"))).toBe("SEA · X");
	});

	test("says when joining asks for a password", () => {
		expect(serverLine(server("EU", { locked: true }))).toBe(
			"EU · X · Password"
		);
	});

	test("falls back to the file name of the map", () => {
		expect(serverLine(server("EU", { mapName: "" }))).toBe("EU · mvm_x");
	});

	test("shows no 0/0 while the server reports no seats", () => {
		expect(seatsText(server("EU"))).toBe("1/10");
		expect(seatsText(server("EU", { players: 0, slots: 0 }))).toBe("");
	});
});

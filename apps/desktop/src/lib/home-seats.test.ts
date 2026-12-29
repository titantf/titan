// What a server row on Home says about the seats (#4822).
import { describe, expect, test } from "bun:test";

import { seatsLeft } from "./home";
import type { Server } from "./types";

function server(
	players: number,
	{ connecting = 0, reserved = 1, slots = 10 } = {}
): Server {
	return {
		address: "10.0.0.1:27015",
		alias: "",
		countryId: "sg",
		featured: false,
		host: "",
		id: "1",
		live: true,
		region: "sea",
		regionName: "Southeast Asia",
		serverId: "1",
		state: {
			bots: 0,
			connecting,
			hostname: "titan.tf",
			locked: false,
			map: "mvm_bigrock",
			mapName: "Big Rock",
			players,
			reserved,
			slots,
			status: "online",
		},
		tags: [],
	};
}

describe("seatsLeft", () => {
	test("the last seat is kept for Titan+", () => {
		expect(seatsLeft(server(9))).toBe("plus");
		expect(seatsLeft(server(8))).toBe("open");
		expect(seatsLeft(server(9, { reserved: 0 }))).toBe("open");
	});

	test("a player who is loading has a seat", () => {
		expect(seatsLeft(server(8, { connecting: 1 }))).toBe("plus");
		expect(seatsLeft(server(9, { connecting: 1 }))).toBe("full");
	});

	test("full, and a server without numbers", () => {
		expect(seatsLeft(server(10))).toBe("full");
		expect(seatsLeft(server(0, { slots: 0 }))).toBe("open");
		expect(seatsLeft({ ...server(0), live: false, state: null })).toBe("open");
	});
});

import { describe, expect, test } from "bun:test";

import {
	joinAddress,
	joinSiteServer,
	onSiteJoin,
	pingsById,
} from "./site-join";

const ID = "65f0a1b2c3d4e5f6a7b8c9d0";

describe("a server titan.tf names", () => {
	test("its link gives the address", () => {
		expect(joinAddress("steam://connect/203.0.113.7:27015")).toBe(
			"203.0.113.7:27015"
		);
		for (const other of ["", "steam://run/440", "https://titan.tf/servers"]) {
			expect(joinAddress(other)).toBe("");
		}
	});

	test("the app root joins it, while it listens", () => {
		const asked: string[] = [];
		const stop = onSiteJoin((address) => asked.push(address));
		joinSiteServer("steam://connect/203.0.113.7:27015");
		joinSiteServer("steam://run/440");
		stop();
		joinSiteServer("steam://connect/203.0.113.8:27015");
		expect(asked).toEqual(["203.0.113.7:27015"]);
	});
});

test("pings go by server id, whole and in range; no answer is left out", () => {
	const servers = [
		{ address: "a:1", serverId: ID },
		{ address: "b:1", serverId: "65f0a1b2c3d4e5f6a7b8c9d1" },
		{ address: "c:1", serverId: "65f0a1b2c3d4e5f6a7b8c9d2" },
		{ address: "d:1", serverId: "not-an-id" },
	];
	expect(
		pingsById(servers, [
			{ address: "a:1", ms: 18.4 },
			{ address: "b:1", ms: null },
			{ address: "c:1", ms: 9000 },
			{ address: "d:1", ms: 20 },
			{ address: "gone:1", ms: 20 },
		])
	).toEqual({ [ID]: 18, "65f0a1b2c3d4e5f6a7b8c9d2": 5000 });
});

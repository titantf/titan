/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { server } from "./server-fixtures";
import { newestServers, sameServersNow } from "./use-live-servers";

const EARLY = "2026-12-01T10:00:00.000Z";
const LATE = "2026-12-01T10:05:00.000Z";

describe("a page's servers follow the server list", () => {
	test("each row takes the list's state, in the page's order", () => {
		const given = [
			server(2, { people: 3, updatedAt: EARLY }),
			server(1, { people: 1, updatedAt: EARLY }),
		];
		const list = [
			server(1, { map: "pl_upward", people: 9, updatedAt: LATE }),
			server(2, { offline: true, updatedAt: EARLY }),
			server(3, { people: 5, updatedAt: LATE }),
		];
		const now = sameServersNow(given, list);
		expect(now.map((s) => s.id)).toEqual(["2", "1"]);
		expect(now[0]?.state).toBeNull();
		expect(now[1]?.state).toMatchObject({ map: "pl_upward", players: 9 });
	});

	test("an older list never takes the page back in time", () => {
		const given = [server(1, { people: 4, updatedAt: LATE })];
		const list = [
			server(1, { people: 2, updatedAt: EARLY }),
			server(2, { people: 6, updatedAt: EARLY }),
		];
		expect(newestServers(given, list).map((s) => s.state?.players)).toEqual([
			4, 6,
		]);
	});

	test("a server that left the list is down, not full of its last players", () => {
		const [gone] = sameServersNow([server(1, { people: 4 })], []);
		expect(gone).toMatchObject({ live: false, players: [], state: null });
	});
});

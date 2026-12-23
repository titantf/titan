import { describe, expect, test } from "bun:test";

import type { ServerView } from "./live";
import { countNow } from "./now";

const server = (
	region: string,
	state: { bots: number; connecting: number; players: number } | null
) =>
	({
		region,
		state: state && { ...state, slots: 32 },
	}) as unknown as ServerView;

const views = [
	server("SEA", { bots: 6, connecting: 1, players: 3 }),
	server("EU", { bots: 0, connecting: 0, players: 1 }),
	server("US", null),
];

describe("who is around right now", () => {
	test("playing is the server list's total, bots left out", () => {
		expect(countNow({ statusKnown: true, views }, []).playing).toBe(5);
	});

	test("online counts someone on the website and in a game once", () => {
		const ids = ["a", "b", "c", "d", "e", "f", "f", "a"];
		expect(countNow({ statusKnown: true, views }, ids)).toEqual({
			online: 6,
			playing: 5,
		});
	});

	test("online is never less than playing", () => {
		expect(countNow({ statusKnown: true, views }, ["a"]).online).toBe(5);
	});

	test("an unknown server status is no 0", () => {
		expect(countNow({ statusKnown: false, views: [] }, ["a", "b"])).toEqual({
			online: 2,
			playing: null,
		});
	});
});

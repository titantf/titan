import { describe, expect, test } from "bun:test";

import {
	LONG_POLL,
	LongPollCursor,
	RconClaimQuerySchema,
	RconClaimResponseSchema,
	RevsQuerySchema,
	RevsRequestSchema,
	RevsResponseSchema,
} from "./index";

const STEAM_ID = "76561198000004321";
const VERSION = {
	build: 7,
	buildName: "winter",
	commit: "a1baad9a",
	major: 2,
	minor: 4,
	required: false,
	revision: 1,
	version: "2.4.1.7",
};

describe("long-poll queries", () => {
	test("wait defaults to 0, accepts the query string and stops at the maximum", () => {
		expect(RconClaimQuerySchema.parse({}).wait).toBe(0);
		expect(RconClaimQuerySchema.parse({ wait: "20" }).wait).toBe(20);
		expect(
			RconClaimQuerySchema.safeParse({
				wait: String(LONG_POLL.maxWaitSeconds + 1),
			}).success
		).toBe(false);
		expect(RconClaimQuerySchema.safeParse({ wait: "-1" }).success).toBe(false);
		expect(RevsQuerySchema.parse({ wait: "20" })).toEqual({ wait: 20 });
	});

	test("cursors are short and URL-safe", () => {
		expect(LongPollCursor.safeParse("6720f1aa.00000001.42").success).toBe(true);
		expect(
			LongPollCursor.safeParse("a".repeat(LONG_POLL.maxCursorLength)).success
		).toBe(true);
		expect(
			LongPollCursor.safeParse("a".repeat(LONG_POLL.maxCursorLength + 1))
				.success
		).toBe(false);
		for (const bad of ["", "a b", "a&wait=0", "a/b", "ä"]) {
			expect(LongPollCursor.safeParse(bad).success).toBe(false);
		}
		expect(RevsQuerySchema.safeParse({ since: "a&b" }).success).toBe(false);
	});

	test("an empty SteamID list is a valid revs call (it waits for the build only)", () => {
		expect(RevsRequestSchema.parse({ steamIds: [] }).steamIds).toEqual([]);
	});
});

describe("long-poll answers", () => {
	test("answers of an API without long-poll support still parse", () => {
		expect(
			RevsResponseSchema.parse({
				revs: { [STEAM_ID]: { wallet: "1733000000000001" } },
				serverTime: 1,
			}).wait
		).toBeUndefined();
		expect(
			RconClaimResponseSchema.parse({
				items: [{ command: "status", id: "6720f1aa6720f1aa6720f1aa" }],
			}).wait
		).toBeUndefined();
	});

	test("long-poll answers carry wait, the cursor and the published build", () => {
		const revs = RevsResponseSchema.parse({
			cursor: "7445108400000003",
			revs: {},
			serverTime: 1,
			version: VERSION,
			wait: 20,
		});
		expect(revs.version?.version).toBe("2.4.1.7");
		expect(revs.wait).toBe(20);
		expect(
			RconClaimResponseSchema.parse({ items: [], wait: 20 }).items
		).toEqual([]);
	});

	test("the build is the bootstrap version section, unknown fields refused", () => {
		expect(
			RevsResponseSchema.safeParse({
				revs: {},
				serverTime: 1,
				version: { ...VERSION, updatedAt: null },
			}).success
		).toBe(false);
	});

	test("a claim answer stays within the plugin's limits", () => {
		const item = { command: "status", id: "6720f1aa6720f1aa6720f1aa" };
		expect(
			RconClaimResponseSchema.safeParse({
				items: Array.from(
					{ length: LONG_POLL.maxRconCommands + 1 },
					() => item
				),
			}).success
		).toBe(false);
		expect(
			RconClaimResponseSchema.safeParse({
				items: [{ ...item, command: "x".repeat(2001) }],
			}).success
		).toBe(false);
		expect(
			RconClaimResponseSchema.safeParse({ items: [], wait: 21 }).success
		).toBe(false);
	});
});

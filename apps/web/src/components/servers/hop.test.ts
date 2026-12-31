/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { toRows } from "./browser-model";
import { canHop, MAX_HOP_MS, nextHop } from "./hop";
import { randomPool } from "./play/play-hero";
import { server } from "./server-fixtures";

describe("canHop", () => {
	test("from a second to a week, never longer than a browser timer holds", () => {
		expect([0, 999, 1000, MAX_HOP_MS, MAX_HOP_MS + 1].map(canHop)).toEqual([
			false,
			false,
			true,
			true,
			false,
		]);
		expect(MAX_HOP_MS).toBeLessThan(2 ** 31);
	});
});

describe("nextHop", () => {
	const rows = toRows([server(1), server(2), server(3)], new Map());
	const [one, two, three] = rows;
	const idOf = (row = one) => row?.server.serverId ?? "";

	test("never picks the last server again while there is another", () => {
		const picks = [0, 0.49, 0.5, 0.99].map((at) =>
			nextHop(rows, idOf(one), () => at)
		);
		expect(picks.map((row) => row?.server.serverId)).toEqual([
			idOf(two),
			idOf(two),
			idOf(three),
			idOf(three),
		]);
	});

	test("one server is better than none, and none is null", () => {
		expect(nextHop(rows.slice(0, 1), idOf(one))).toBe(one ?? null);
		expect(nextHop([], null)).toBeNull();
	});

	test("its pool has no server that is down or full", () => {
		const pool = randomPool(
			toRows(
				[
					server(1, { offline: true }),
					server(2, { people: 24, slots: 24 }),
					server(3),
				],
				new Map()
			)
		);
		expect(pool.map((row) => row.server.serverId)).toEqual([idOf(three)]);
	});
});

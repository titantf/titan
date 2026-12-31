/// <reference types="bun" />
// Climbs that wait for the server's answer: kept over a reload with their
// key, gone once answered, never older than the server accepts.
import { afterEach, expect, test } from "bun:test";

import { learnServerClock } from "@/lib/server-clock";

import {
	dropUnsent,
	keepUnsent,
	readUnsent,
	UNSENT_KEY,
	type UnsentClimb,
	type UnsentStorage,
} from "./climb-unsent";

function browser(initial?: string) {
	const values = new Map<string, string>();
	if (initial !== undefined) {
		values.set(UNSENT_KEY, initial);
	}
	const storage: UnsentStorage = {
		getItem: (key) => values.get(key) ?? null,
		setItem: (key, value) => {
			values.set(key, value);
		},
	};
	return storage;
}

const climb = (runId: string, startedAt = new Date()): UnsentClimb => ({
	body: { cls: "scout", steps: [{ at: 0, side: 1 }] },
	key: `key-${runId}`,
	runId,
	startedAt: startedAt.toISOString(),
});

/** titan.tf's clock, as an answer of the API tells it. */
const serverIs = (ms: number) =>
	learnServerClock(new Headers({ date: new Date(ms).toUTCString() }), true);

afterEach(() => serverIs(Date.now()));

test("a kept climb is still there after a reload, with the same key", () => {
	const storage = browser();
	keepUnsent(climb("a"), storage);
	keepUnsent(climb("b"), storage);
	expect(readUnsent(storage).map((c) => c.key)).toEqual(["key-a", "key-b"]);
});

test("the same run is kept once, and gone after its answer", () => {
	const storage = browser();
	keepUnsent(climb("a"), storage);
	keepUnsent(climb("a"), storage);
	expect(readUnsent(storage)).toHaveLength(1);
	dropUnsent("a", storage);
	expect(readUnsent(storage)).toEqual([]);
});

test("a run too old for the server is not sent again", () => {
	const storage = browser();
	keepUnsent(climb("old", new Date(Date.now() - 3 * 60 * 60_000)), storage);
	keepUnsent(climb("new"), storage);
	expect(readUnsent(storage).map((c) => c.runId)).toEqual(["new"]);
});

test("a clock that is hours fast does not make a kept climb too old", () => {
	const storage = browser();
	const server = Date.now() - 3 * 60 * 60_000;
	serverIs(server);
	keepUnsent(climb("a", new Date(server - 60_000)), storage);
	expect(readUnsent(storage).map((c) => c.runId)).toEqual(["a"]);
});

test("only the newest five stay", () => {
	const storage = browser();
	for (const id of ["a", "b", "c", "d", "e", "f"]) {
		keepUnsent(climb(id), storage);
	}
	expect(readUnsent(storage).map((c) => c.runId)).toEqual([
		"b",
		"c",
		"d",
		"e",
		"f",
	]);
});

test("broken or blocked storage reads as nothing to send", () => {
	expect(readUnsent(browser("{not json"))).toEqual([]);
	expect(readUnsent(browser('[{"runId":"a"}]'))).toEqual([]);
	expect(readUnsent(null)).toEqual([]);
	const blocked: UnsentStorage = {
		getItem: () => {
			throw new Error("blocked");
		},
		setItem: () => {
			throw new Error("blocked");
		},
	};
	expect(() => keepUnsent(climb("a"), blocked)).not.toThrow();
});

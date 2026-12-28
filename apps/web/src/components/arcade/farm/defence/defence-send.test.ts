/// <reference types="bun" />
// A finished defence run: what the server's answer means for it, and the ones
// that wait in this browser for an answer.
import { expect, test } from "bun:test";

import { ApiError } from "@/lib/api-client";
import { sentError, statusOf } from "./defence-send";
import {
	dropUnsent,
	keepUnsent,
	readUnsent,
	UNSENT_KEY,
	type UnsentDefence,
	type UnsentStorage,
} from "./defence-unsent";

const answer = (status: number, code: string) =>
	sentError(new ApiError(status, code, "test")).kind;

test("no answer, a busy farm or a broken server keeps the run", () => {
	expect(sentError(new TypeError("Failed to fetch")).kind).toBe("waiting");
	expect(answer(503, "OUTCOME_UNKNOWN")).toBe("waiting");
	expect(answer(429, "RATE_LIMITED")).toBe("waiting");
	expect(answer(409, "IN_PROGRESS")).toBe("waiting");
	expect(answer(409, "FARM_BUSY")).toBe("waiting");
});

test("signed out or signed in as somebody else keeps the run", () => {
	expect(answer(401, "UNAUTHORIZED")).toBe("waiting");
	expect(answer(403, "DEFENCE_RUN_NOT_YOURS")).toBe("waiting");
});

test("a run the server already counted is stored", () => {
	expect(answer(409, "DEFENCE_RUN_FINISHED")).toBe("stored");
	expect(answer(409, "IDEMPOTENT_REPLAY_UNAVAILABLE")).toBe("stored");
});

test("a refused run is not sent again", () => {
	expect(answer(422, "DEFENCE_REPLAY_REJECTED")).toBe("refused");
	expect(answer(410, "DEFENCE_RUN_EXPIRED")).toBe("refused");
});

test("a run that was sent again says what became of it", () => {
	const reason = () => "Why.";
	const lost = sentError(new TypeError("Failed to fetch"));
	expect(statusOf(lost, reason)).toEqual({
		kept: true,
		kind: "unsaved",
		why: "Why.",
	});
	const refused = sentError(new ApiError(410, "DEFENCE_RUN_EXPIRED", "test"));
	expect(statusOf(refused, reason)).toEqual({
		kept: false,
		kind: "unsaved",
		why: "Why.",
	});
	const counted = sentError(new ApiError(409, "DEFENCE_RUN_FINISHED", "test"));
	expect(statusOf(counted, reason)).toEqual({ kind: "stored" });
});

function browser(initial?: string): UnsentStorage {
	const values = new Map<string, string>();
	if (initial !== undefined) {
		values.set(UNSENT_KEY, initial);
	}
	return {
		getItem: (key) => values.get(key) ?? null,
		setItem: (key, value) => {
			values.set(key, value);
		},
	};
}

const run = (runId: string, startedAt = new Date()): UnsentDefence => ({
	body: {
		orders: [{ act: "plant", crop: "squash", lane: 0, tick: 3, tile: 1 }],
		ticks: 400,
	},
	key: `key-${runId}`,
	runId,
	startedAt: startedAt.toISOString(),
});

test("a kept run is still there after a reload, with the same key", () => {
	const storage = browser();
	keepUnsent(run("a"), storage);
	keepUnsent(run("b"), storage);
	expect(readUnsent(storage).map((r) => r.key)).toEqual(["key-a", "key-b"]);
	dropUnsent("a", storage);
	expect(readUnsent(storage).map((r) => r.runId)).toEqual(["b"]);
});

test("a run older than two hours is not sent", () => {
	const storage = browser();
	keepUnsent(run("old", new Date(Date.now() - 2 * 60 * 60_000)), storage);
	expect(readUnsent(storage)).toEqual([]);
});

test("only the newest five are kept, and a broken list reads as none", () => {
	const storage = browser();
	for (const id of ["1", "2", "3", "4", "5", "6"]) {
		keepUnsent(run(id), storage);
	}
	expect(readUnsent(storage).map((r) => r.runId)).toEqual([
		"2",
		"3",
		"4",
		"5",
		"6",
	]);
	expect(readUnsent(browser("not json"))).toEqual([]);
	expect(readUnsent(browser('[{"runId":"x"}]'))).toEqual([]);
});

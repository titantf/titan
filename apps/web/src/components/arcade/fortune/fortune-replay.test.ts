/// <reference types="bun" />

// A game action whose answer never came is sent again with the same key, so
// the server replays the first result; a refusal ends it at once.
import { describe, expect, test } from "bun:test";
import { ApiError, RequestTimeoutError } from "@/lib/api-client";
import {
	REPLAY_BACKOFF_MS,
	REPLAY_MAX_WAIT_MS,
	REPLAY_RETRIES,
	replayDelay,
	replayFailureText,
	UNANSWERED_TEXT,
	withReplay,
} from "./fortune-replay";

/** A send that fails with each of `errors` in turn, then answers `answer`. */
function script<R>(errors: unknown[], answer: R) {
	const keys: string[] = [];
	const send = (key: string) => {
		keys.push(key);
		const error = errors[keys.length - 1];
		return error === undefined
			? Promise.resolve(answer)
			: Promise.reject(error);
	};
	return { keys, send };
}

let counter = 0;
const options = (waits: number[] = []) => ({
	newKey: () => {
		counter += 1;
		return `key-${counter}`;
	},
	sleep: (ms: number) => {
		waits.push(ms);
		return Promise.resolve();
	},
});

describe("withReplay", () => {
	test("a timeout is sent again with the same key and ends in the replayed result", async () => {
		const waits: number[] = [];
		const { keys, send } = script([new RequestTimeoutError(20_000)], {
			coins: 392,
		});
		const result = await withReplay(send, options(waits));
		expect(result).toEqual({ coins: 392 });
		expect(keys).toHaveLength(2);
		expect(keys[0]).toBe(keys[1]);
		expect(waits).toEqual([REPLAY_BACKOFF_MS[0]]);
	});

	test("in progress and a proxy 502 keep the key until the answer comes", async () => {
		const { keys, send } = script(
			[
				new ApiError(409, "IN_PROGRESS", "Still working"),
				new ApiError(502, "HTTP_502", "Bad gateway"),
			],
			"done"
		);
		expect(await withReplay(send, options())).toBe("done");
		expect(new Set(keys).size).toBe(1);
		expect(keys).toHaveLength(3);
	});

	test("a refusal ends the action at once, without a retry", async () => {
		const refusal = new ApiError(400, "NOT_ENOUGH_COINS", "Not enough coins");
		const { keys, send } = script([refusal], "never");
		await expect(withReplay(send, options())).rejects.toBe(refusal);
		expect(keys).toHaveLength(1);
	});

	test("it gives up after the last retry and throws the last error", async () => {
		const errors = Array.from(
			{ length: REPLAY_RETRIES + 1 },
			() => new RequestTimeoutError(20_000)
		);
		const { keys, send } = script(errors, "never");
		await expect(withReplay(send, options())).rejects.toBe(
			errors[REPLAY_RETRIES]
		);
		expect(keys).toHaveLength(REPLAY_RETRIES + 1);
	});

	test("every action gets a key of its own", async () => {
		const a = script([], 1);
		const b = script([], 2);
		const opts = options();
		await withReplay(a.send, opts);
		await withReplay(b.send, opts);
		expect(a.keys[0]).not.toBe(b.keys[0]);
	});
});

describe("replayDelay", () => {
	test("follows Retry-After, capped", () => {
		const soon = new ApiError(503, "OUTCOME_UNKNOWN", "x", null, "r", 2000);
		const late = new ApiError(429, "RATE_LIMITED", "x", null, "r", 600_000);
		expect(replayDelay(soon, 0)).toBe(2000);
		expect(replayDelay(late, 0)).toBe(REPLAY_MAX_WAIT_MS);
	});

	test("backs off, then repeats the last wait", () => {
		const error = new RequestTimeoutError(20_000);
		expect(replayDelay(error, 0)).toBe(REPLAY_BACKOFF_MS[0]);
		expect(replayDelay(error, 1)).toBe(REPLAY_BACKOFF_MS[1]);
		expect(replayDelay(error, 5)).toBe(REPLAY_BACKOFF_MS.at(-1) as number);
	});
});

describe("replayFailureText", () => {
	test("a refusal shows the server's message", () => {
		expect(
			replayFailureText(
				new ApiError(400, "NOT_ENOUGH_COINS", "Not enough coins")
			)
		).toBe("Not enough coins");
	});

	test("no answer says the map was refreshed instead of 'try again'", () => {
		expect(replayFailureText(new RequestTimeoutError(20_000))).toBe(
			UNANSWERED_TEXT
		);
		expect(replayFailureText(new TypeError("Failed to fetch"))).toBe(
			UNANSWERED_TEXT
		);
		expect(
			replayFailureText(new ApiError(503, "OUTCOME_UNKNOWN", "Unknown"))
		).toBe(UNANSWERED_TEXT);
	});
});

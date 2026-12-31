/// <reference types="bun" />
// The result of a round is sent for as long as the server takes it.
import { expect, test } from "bun:test";
import { RHYTHM_GRACE_MS } from "@hype/contracts/rhythm-rules";

import { ApiError } from "@/lib/api-client";
import { SEND_TRIES, sendResult } from "./rhythm-send";

/** Answers from `from` milliseconds on; before that there is no connection. */
function serverBackAt(from: number) {
	let now = 0;
	let tries = 0;
	return {
		send: () => {
			tries += 1;
			return now >= from
				? Promise.resolve("paid")
				: Promise.reject(new TypeError("Failed to fetch"));
		},
		sleep: (ms: number) => {
			now += ms;
			return Promise.resolve();
		},
		tries: () => tries,
	};
}

test("a restart of half a minute does not cost the round", async () => {
	const server = serverBackAt(30_000);
	expect(await sendResult(server.send, server.sleep)).toBe("paid");
	expect(30_000).toBeLessThan(RHYTHM_GRACE_MS);
});

test("it gives up when the server no longer takes the result", async () => {
	const server = serverBackAt(Number.POSITIVE_INFINITY);
	await expect(sendResult(server.send, server.sleep)).rejects.toThrow();
	expect(server.tries()).toBe(SEND_TRIES);
	// The server refuses more than twenty a minute.
	expect(SEND_TRIES).toBeLessThan(20);
});

test("a refusal is not sent again", async () => {
	let tries = 0;
	const refused = () => {
		tries += 1;
		return Promise.reject(new ApiError(409, "TOO_LATE", "Too late"));
	};
	await expect(sendResult(refused, () => Promise.resolve())).rejects.toThrow();
	expect(tries).toBe(1);
});

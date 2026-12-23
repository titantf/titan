import { describe, expect, test } from "bun:test";

import {
	isRepeatable,
	isRestartError,
	RESTART_WAITS_MS,
	restartWaits,
	throughRestart,
} from "./api-restart";

const refused = (code: string) =>
	new TypeError("fetch failed", { cause: { code } });

const noSleep = () => Promise.resolve();

describe("throughRestart", () => {
	test("waits out a restarting API and returns its answer", async () => {
		let calls = 0;
		const waited: number[] = [];
		const res = await throughRestart(
			() => {
				calls += 1;
				if (calls < 3) {
					const code = calls === 1 ? "ECONNREFUSED" : "EAI_AGAIN";
					return Promise.reject(refused(code));
				}
				return Promise.resolve(new Response("ok"));
			},
			[10, 20, 30],
			(ms) => {
				waited.push(ms);
				return Promise.resolve();
			}
		);
		expect(await res.text()).toBe("ok");
		expect(calls).toBe(3);
		expect(waited).toEqual([10, 20]);
	});

	test("gives up after the last wait with the connection error", async () => {
		let calls = 0;
		const run = throughRestart(
			() => {
				calls += 1;
				return Promise.reject(refused("ECONNREFUSED"));
			},
			[1, 1],
			noSleep
		);
		await expect(run).rejects.toThrow("fetch failed");
		expect(calls).toBe(3);
	});

	test("any other error is thrown at once", async () => {
		let calls = 0;
		const run = throughRestart(
			() => {
				calls += 1;
				return Promise.reject(new Error("boom"));
			},
			[1, 1],
			noSleep
		);
		await expect(run).rejects.toThrow("boom");
		expect(calls).toBe(1);
	});

	test("an HTTP error answer is returned, not tried again", async () => {
		let calls = 0;
		const res = await throughRestart(
			() => {
				calls += 1;
				return Promise.resolve(new Response("bad", { status: 500 }));
			},
			[1],
			noSleep
		);
		expect(res.status).toBe(500);
		expect(calls).toBe(1);
	});

	test("a busy answer (503) is waited out within the budget", async () => {
		let calls = 0;
		const waited: number[] = [];
		const res = await throughRestart(
			() => {
				calls += 1;
				const status = calls < 3 ? 503 : 200;
				return Promise.resolve(new Response("x", { status }));
			},
			[10, 20, 30],
			(ms) => {
				waited.push(ms);
				return Promise.resolve();
			},
			100
		);
		expect(res.status).toBe(200);
		expect(waited).toEqual([10, 20]);
	});

	test("a busy answer is returned once the budget is spent", async () => {
		let calls = 0;
		const res = await throughRestart(
			() => {
				calls += 1;
				return Promise.resolve(new Response("down", { status: 503 }));
			},
			[10, 20, 30],
			noSleep,
			25
		);
		expect(res.status).toBe(503);
		expect(calls).toBe(2);
	});
});

describe("restartWaits", () => {
	test("waits on a running site, never while next build renders pages", () => {
		expect(restartWaits("phase-production-server")).toEqual(RESTART_WAITS_MS);
		expect(restartWaits(undefined)).toEqual(RESTART_WAITS_MS);
		expect(restartWaits("phase-production-build")).toEqual([]);
	});
});

describe("isRestartError", () => {
	test("only fetch failures with a connection code", () => {
		expect(isRestartError(refused("ECONNREFUSED"))).toBe(true);
		expect(isRestartError(refused("EAI_AGAIN"))).toBe(true);
		expect(isRestartError(refused("CERT_HAS_EXPIRED"))).toBe(false);
		expect(isRestartError(new TypeError("x is not a function"))).toBe(false);
		expect(isRestartError(new Error("fetch failed"))).toBe(false);
	});
});

describe("isRepeatable", () => {
	test("GET and HEAD only", () => {
		expect(isRepeatable()).toBe(true);
		expect(isRepeatable({ method: "head" })).toBe(true);
		expect(isRepeatable({ method: "POST" })).toBe(false);
		expect(isRepeatable({ method: "DELETE" })).toBe(false);
	});
});

// bun test apps/server/src/lib/in-turn.test.ts
import { describe, expect, test } from "bun:test";
import { setTimeout as sleep } from "node:timers/promises";

import { inTurn } from "./in-turn";

describe("inTurn", () => {
	test("never runs two reads at once and keeps their order", async () => {
		let running = 0;
		let most = 0;
		const read =
			<T>(value: T, ms: number) =>
			async () => {
				running += 1;
				most = Math.max(most, running);
				await sleep(ms);
				running -= 1;
				return value;
			};
		const [first, second, third] = await inTurn([
			read("slow", 15),
			read(2, 5),
			read([3], 0),
		]);
		expect([first, second, third]).toEqual(["slow", 2, [3]]);
		expect(most).toBe(1);
	});

	test("a failed read stops the ones after it", async () => {
		let reached = false;
		await expect(
			inTurn([
				() => Promise.reject(new Error("read failed")),
				() => {
					reached = true;
					return Promise.resolve();
				},
			])
		).rejects.toThrow("read failed");
		expect(reached).toBe(false);
	});
});

/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { inTime, within } from "./time-limit";

const never = () => new Promise<null>(() => undefined);

describe("within", () => {
	test("passes an answer and an error on", async () => {
		expect(await within(Promise.resolve(7), 50, "Too slow.")).toBe(7);
		await expect(
			within(Promise.reject(new Error("no")), 50, "Too slow.")
		).rejects.toThrow("no");
	});

	test("ends a wait with a sentence for the player", async () => {
		await expect(within(never(), 5, "Too slow.")).rejects.toMatchObject({
			code: "TIMEOUT",
			message: "Too slow.",
		});
	});
});

test("only commands that hand Steam a link have a limit", () => {
	const work = never();
	expect(inTime("list_servers", work)).toBe(work);
	expect(inTime("connect_server", Promise.resolve(null))).not.toBe(work);
});

/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { endSession } from "@/lib/sign-out";

describe("ending this browser's session", () => {
	test("is done once the API says so", async () => {
		expect(await endSession(async () => ({ error: null }))).toBe(true);
	});

	test("is not done when the API refuses", async () => {
		expect(await endSession(async () => ({ error: { status: 500 } }))).toBe(
			false
		);
	});

	test("is not done, and does not throw, without a connection", async () => {
		const offline = () => Promise.reject(new TypeError("Failed to fetch"));
		expect(await endSession(offline)).toBe(false);
	});
});

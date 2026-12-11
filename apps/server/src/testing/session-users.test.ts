import { describe, expect, test } from "bun:test";
import { createHmac } from "node:crypto";

import { sessionCookie, steamIdAt } from "./session-users";

describe("sessionCookie", () => {
	test("is Better Auth's signed session cookie header", () => {
		const signature = createHmac("sha256", "secret")
			.update("tok")
			.digest("base64");
		expect(sessionCookie("tok", "secret")).toBe(
			`hype.session_token=${encodeURIComponent(`tok.${signature}`)}`
		);
	});
});

describe("steamIdAt", () => {
	test("counts from the block's base without losing 64-bit precision", () => {
		expect(steamIdAt(76_561_198_300_000_000n, 1)).toBe("76561198300000001");
		expect(steamIdAt(76_561_198_300_000_000n, 42)).toBe("76561198300000042");
	});
});

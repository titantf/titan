/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { banEnd } from "./ban";

describe("ban notice", () => {
	test("says when a ban ends, with the year", () => {
		const text = banEnd({
			expiresAt: "2028-06-15T12:00:00.000Z",
			permanent: false,
		});
		expect(text).toStartWith("Ends Jun 15, 2028");
	});

	test("a ban without an end is permanent", () => {
		expect(banEnd({ expiresAt: null, permanent: true })).toBe("Permanent ban");
		expect(banEnd({ expiresAt: null, permanent: false })).toBe("Permanent ban");
	});
});

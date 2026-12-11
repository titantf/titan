import { describe, expect, test } from "bun:test";

import { smallAvatar } from "./avatar";

describe("smallAvatar", () => {
	test("maps Steam full avatars to the 64 px variant", () => {
		expect(smallAvatar("https://avatars.steamstatic.com/abc123_full.jpg")).toBe(
			"https://avatars.steamstatic.com/abc123_medium.jpg"
		);
		expect(
			smallAvatar("https://avatars.akamai.steamstatic.com/ff00_full.jpg")
		).toBe("https://avatars.akamai.steamstatic.com/ff00_medium.jpg");
	});

	test("leaves other URLs alone and drops empty values", () => {
		expect(smallAvatar("/demo/avatars/01.svg")).toBe("/demo/avatars/01.svg");
		expect(smallAvatar("https://cdn.discordapp.com/a_full.jpg")).toBe(
			"https://cdn.discordapp.com/a_full.jpg"
		);
		expect(smallAvatar("")).toBeUndefined();
		expect(smallAvatar(null)).toBeUndefined();
	});

	test("drops Steam's default question mark picture", () => {
		const hash = "fef49e7fa7e1997310d705b2a6158ff8dc1cdfeb";
		for (const suffix of ["", "_medium", "_full"]) {
			expect(
				smallAvatar(`https://avatars.steamstatic.com/${hash}${suffix}.jpg`)
			).toBeUndefined();
		}
	});
});

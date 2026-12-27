import { describe, expect, test } from "bun:test";

import { fitTitle } from "./fit-title";

const long = "x".repeat(55);

describe("a title that search results show whole", () => {
	test("is the first one with room for the site's name", () => {
		expect(fitTitle("x".repeat(54), "short")).toBe("x".repeat(54));
		expect(fitTitle(long, "short", "shorter")).toBe("short");
	});

	test("is the last one when none has room", () => {
		expect(fitTitle(long)).toBe(long);
		expect(fitTitle(`${long}yy`, `${long}y`)).toBe(`${long}y`);
	});
});

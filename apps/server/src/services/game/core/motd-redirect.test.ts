// The MOTD sign-in link lands on `webOrigin() + safeRedirect(redirect)`.
// The game servers ask for `/welcome`; nothing a server (or a tampered
// request) passes may send the player off the site.
import { describe, expect, test } from "bun:test";

import { safeRedirect } from "./motd";

const ORIGIN = "https://titan.tf";

describe("MOTD sign-in redirect", () => {
	test("same-site paths are kept, the welcome page first", () => {
		expect(safeRedirect("/welcome")).toBe("/welcome");
		expect(safeRedirect("/welcome?ingame=1")).toBe("/welcome?ingame=1");
		expect(safeRedirect("/contracts?kind=drop&show=ready")).toBe(
			"/contracts?kind=drop&show=ready"
		);
		expect(safeRedirect("/")).toBe("/");
	});

	test("a link to a part of a page opens that part (#2926)", () => {
		for (const path of ["/trading#trade-65a1", "/commands?q=shop+item"]) {
			expect(safeRedirect(path)).toBe(path);
		}
	});

	test("anything else lands on the home page", () => {
		for (const bad of [
			undefined,
			null,
			"",
			"welcome",
			"https://evil.example/welcome",
			"http://evil.example",
			"//evil.example/welcome",
			"///evil.example",
			"/\\evil.example",
			"\\\\evil.example",
			"\\/evil.example",
			"/@evil.example",
			"javascript:alert(1)",
			"/../admin",
			"/welcome/../../admin",
			"/welcome\r\nSet-Cookie: x=1",
			" /welcome",
			`/${"a".repeat(250)}`,
		]) {
			expect(safeRedirect(bad)).toBe("/");
		}
	});

	test("whatever comes in, the landing URL stays on the site", () => {
		for (const input of [
			"/welcome",
			"//evil.example",
			"/\\evil.example",
			"/%2F%2Fevil.example",
			"/%5C%5Cevil.example",
			"/.evil.example",
			"/-/evil.example",
			"/?next=https://evil.example",
			"/#//evil.example",
			"/#@evil.example",
		]) {
			const url = new URL(`${ORIGIN}${safeRedirect(input)}`);
			expect(url.origin).toBe(ORIGIN);
		}
	});
});

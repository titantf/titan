import { describe, expect, test } from "bun:test";

import { returnHere, steamSignInUrl } from "@/lib/steam-sign-in";

describe("steamSignInUrl", () => {
	test("sends refused sign-ins to /login, which shows the error", () => {
		const url = new URL(steamSignInUrl("/plus?x=1"), "https://titan.tf");
		expect(url.pathname).toBe("/api/auth/steam/sign-in");
		expect(url.searchParams.get("callbackURL")).toBe("/plus?x=1");
		const error = new URL(
			url.searchParams.get("errorCallbackURL") ?? "",
			"https://titan.tf"
		);
		expect(error.pathname).toBe("/login");
		expect(error.searchParams.get("callbackURL")).toBe("/plus?x=1");
	});

	test("defaults to the home page", () => {
		const url = new URL(steamSignInUrl(), "https://titan.tf");
		expect(url.searchParams.get("callbackURL")).toBe("/");
	});
});

describe("returnHere", () => {
	const at = (address: string) => new URL(address, "https://titan.tf");

	test("a link back to this page keeps its filters, open item and #part", () => {
		expect(returnHere("/shop", at("/shop?item=a1"))).toBe("/shop?item=a1");
		expect(returnHere("/market", at("/market?quality=unusual&page=2"))).toBe(
			"/market?quality=unusual&page=2"
		);
		expect(returnHere("/forum/thread/a1", at("/forum/thread/a1#b2"))).toBe(
			"/forum/thread/a1#b2"
		);
	});

	test("a link that holds the same filters gains only the #part", () => {
		expect(returnHere("/maps?q=a+b", at("/maps?q=a%20b#top"))).toBe(
			"/maps?q=a%20b#top"
		);
	});

	test("another page, another view and a #part of its own stay", () => {
		const here = at("/shop?item=a1#x");
		for (const asked of ["/plus", "/", "/shop?item=b2", "/shop#deals"]) {
			expect(returnHere(asked, here)).toBe(asked);
		}
	});

	test("on /login the #part belongs to the page that was asked for", () => {
		const login = at("/login?callbackURL=%2Fsettings%2Fcustomization#look");
		expect(returnHere("/settings/customization", login)).toBe(
			"/settings/customization#look"
		);
		expect(returnHere("/", login)).toBe("/");
	});
});

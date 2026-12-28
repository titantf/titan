/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { placeOnPage } from "./follow-on-page";

const POST = "https://titan.tf/activity/5f0000000000000000000001";

describe("a notification that leads to the page that is open", () => {
	test("names the place on it", () => {
		const href = "/activity/5f0000000000000000000001#comment-1";
		expect(placeOnPage(href, POST)).toBe("#comment-1");
		expect(placeOnPage(href, `${POST}#comment-9`)).toBe("#comment-1");
		expect(placeOnPage("/trading#trade-1", "https://titan.tf/trading")).toBe(
			"#trade-1"
		);
	});

	test("any other link is followed as always", () => {
		for (const href of [
			"/activity/5f0000000000000000000001",
			"/activity/5f0000000000000000000002#comment-1",
			"/activity/5f0000000000000000000001?sort=new#comment-1",
			"https://example.com/activity/5f0000000000000000000001#comment-1",
		]) {
			expect(placeOnPage(href, POST)).toBe("");
		}
	});
});

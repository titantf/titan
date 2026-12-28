/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { type AskedUrl, changedHref, wantedOf } from "./wanted-url";

const url = (path: string) => new URL(path, "https://titan.tf");

describe("two choices, the second before the page of the first is here (#4338)", () => {
	test("both are in the address", () => {
		const shown = url("/bans?q=ada&page=3");
		const first: AskedUrl = {
			from: "/bans?q=ada&page=3",
			to: changedHref(wantedOf(null, shown), { type: "ban" }),
		};
		expect(first.to).toBe("/bans?q=ada&type=ban");
		expect(changedHref(wantedOf(first, shown), { sort: "oldest" })).toBe(
			"/bans?q=ada&type=ban&sort=oldest"
		);
	});

	test("once another page is on screen, that one counts", () => {
		const asked = { from: "/bans", to: "/bans?type=ban" };
		for (const path of ["/bans?type=ban", "/bans?q=bob", "/maps"]) {
			expect(wantedOf(asked, url(path)).href).toBe(url(path).href);
		}
	});
});

describe("changedHref", () => {
	test("no value drops a param, and the plain list has the plain link", () => {
		expect(
			changedHref(url("/maps?mode=mvm&cursor=x"), { mode: null, q: "" })
		).toBe("/maps");
	});
});

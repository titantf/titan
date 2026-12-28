/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { LEADERBOARD_CHILDREN } from "@/config/leaderboard-pages";
import { PROFILE_PAGES, profileHref } from "@/config/profile-pages";
import { cleanAddress } from "@/lib/clean-addresses";

/** Where an old address leads; it must be there in one step. */
function movedTo(address: string): string | null {
	const { pathname, search } = new URL(address, "https://titan.tf");
	const to = cleanAddress(pathname, search);
	if (to) {
		const next = new URL(to, "https://titan.tf");
		expect(cleanAddress(next.pathname, next.search)).toBeNull();
	}
	return to;
}

describe("old leaderboard addresses", () => {
	test("each board has its own", () => {
		expect(movedTo("/leaderboards?tab=couples")).toBe("/leaderboards/couples");
		expect(movedTo("/leaderboards?tab=couples&sort=new&page=2")).toBe(
			"/leaderboards/couples?sort=new&page=2"
		);
		for (const { href } of LEADERBOARD_CHILDREN) {
			expect(movedTo(`/leaderboards?tab=${href.split("/").at(-1)}`)).toBe(href);
		}
	});

	test("a region or country opens Career, the board they were made for (#2051)", () => {
		for (const scope of ["region=eu", "country=SG"]) {
			const career = `/leaderboards/career?${scope}`;
			expect(movedTo(`/leaderboards?${scope}`)).toBe(career);
			expect(movedTo(`/leaderboards?tab=nope&${scope}`)).toBe(career);
			expect(movedTo(career)).toBeNull();
		}
		expect(movedTo("/leaderboards?tab=activity&region=eu")).toBe(
			"/leaderboards/activity?region=eu"
		);
		expect(movedTo("/leaderboards?tab=overall")).toBe("/leaderboards/career");
	});

	test("an unknown board opens the first one", () => {
		expect(movedTo("/leaderboards?tab=nope")).toBe("/leaderboards");
		expect(movedTo("/leaderboards")).toBeNull();
	});
});

describe("old profile addresses", () => {
	const ID = "76561198000000001";

	test("each tab has its own page; Activity is the profile", () => {
		for (const { id } of PROFILE_PAGES) {
			expect(movedTo(`/u/${ID}?tab=${id}`)).toBe(profileHref(ID, id));
		}
		expect(movedTo(`/u/${ID}?tab=comments&from=discord`)).toBe(
			`/u/${ID}/comments?from=discord`
		);
		expect(movedTo(`/u/${ID}?tab=nope`)).toBe(`/u/${ID}`);
	});

	test("the Staff view", () => {
		expect(movedTo(`/u/${ID}?view=staff`)).toBe(`/u/${ID}/staff`);
		expect(movedTo(`/u/${ID}?tab=chat&view=staff`)).toBe(`/u/${ID}/staff`);
		expect(movedTo(`/u/${ID}?view=player`)).toBe(`/u/${ID}`);
	});

	test("a profile with other parts in its query stays", () => {
		expect(movedTo(`/u/${ID}`)).toBeNull();
		expect(movedTo(`/u/${ID}?present=abc123`)).toBeNull();
	});
});

describe("old collection addresses", () => {
	const ID = "76561198000000001";

	test("the checklist has its own page, yours and a player's", () => {
		expect(movedTo("/collection?view=checklist")).toBe("/collection/checklist");
		expect(movedTo(`/collection/${ID}?view=checklist&from=discord`)).toBe(
			`/u/${ID}/collection/checklist?from=discord#profile-tabs`
		);
	});

	test("any other view is the book", () => {
		expect(movedTo("/collection?view=nope")).toBe("/collection");
		expect(movedTo(`/collection/${ID}?view=book`)).toBe(
			`/u/${ID}/collection#profile-tabs`
		);
		expect(movedTo("/collection")).toBeNull();
	});

	test("a player's pages are tabs of their profile, opened at the tabs (#3638)", () => {
		expect(movedTo(`/collection/${ID}`)).toBe(
			`/u/${ID}/collection#profile-tabs`
		);
		expect(movedTo(`/collection/${ID}/checklist`)).toBe(
			`/u/${ID}/collection/checklist#profile-tabs`
		);
		expect(movedTo(`/collection/${ID}/pets`)).toBe(
			`/u/${ID}/collection/pets#profile-tabs`
		);
		expect(movedTo(`/inventory/${ID}?category=Hat&sort=2`)).toBe(
			`/u/${ID}/inventory?category=Hat&sort=2#profile-tabs`
		);
	});

	test("the viewer's own pages and the tools stay", () => {
		for (const path of [
			"/inventory",
			"/inventory?category=Chest",
			"/inventory/quicksell",
			"/collection/checklist",
			"/collection/pets",
			"/collection/art",
		]) {
			expect(movedTo(path), path).toBeNull();
		}
	});
});

describe("old home feed addresses", () => {
	test("each tab has its own page, from Home and from /activity", () => {
		expect(movedTo("/?tab=recent")).toBe("/feed/recent");
		expect(movedTo("/activity?tab=news&from=discord")).toBe(
			"/feed/news?from=discord"
		);
		expect(movedTo("/?tab=guild")).toBe("/feed/guild");
	});

	test("For You and unknown tabs are the feed itself", () => {
		expect(movedTo("/?tab=foryou")).toBe("/");
		expect(movedTo("/?tab=nope&lunar-new-year=2027")).toBe(
			"/?lunar-new-year=2027"
		);
		expect(movedTo("/activity?tab=nope")).toBe("/activity");
		expect(movedTo("/")).toBeNull();
		expect(movedTo("/activity")).toBeNull();
	});
});

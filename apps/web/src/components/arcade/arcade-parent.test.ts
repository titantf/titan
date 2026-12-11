/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { arcadeParent } from "./arcade-parent";

describe("arcade back link", () => {
	test("a game goes back to the Arcade", () => {
		for (const game of [
			"climb",
			"farm",
			"coinflips",
			"jackpot",
			"lottery",
			"breakthesafe",
			"chests",
			"giveaways",
		]) {
			expect(arcadeParent(`/arcade/${game}`)).toEqual({
				href: "/arcade",
				label: "Arcade",
			});
		}
	});

	test("a game's sub-page goes back to its game, named as in the sidebar", () => {
		expect(arcadeParent("/arcade/coinflips/history")).toEqual({
			href: "/arcade/coinflips",
			label: "Coinflips",
		});
		expect(arcadeParent("/arcade/coinflips/42")).toEqual({
			href: "/arcade/coinflips",
			label: "Coinflips",
		});
		expect(arcadeParent("/arcade/breakthesafe/fair")?.label).toBe(
			"Break the Safe"
		);
		expect(arcadeParent("/arcade/lottery/history")?.label).toBe("Lottery");
		expect(arcadeParent("/arcade/jackpot/fair")?.label).toBe("Jackpot");
		expect(arcadeParent("/arcade/giveaways/abc123")?.label).toBe("Giveaways");
	});

	test("a new game needs no setup", () => {
		expect(arcadeParent("/arcade/fort-fortune")).toEqual({
			href: "/arcade",
			label: "Arcade",
		});
		expect(arcadeParent("/arcade/fort-fortune/history")).toEqual({
			href: "/arcade/fort-fortune",
			label: "Fort Fortune",
		});
		expect(
			arcadeParent(
				"/arcade/fortune/7",
				new Map([["/arcade/fortune", "Fort Fortune"]])
			)?.label
		).toBe("Fort Fortune");
	});

	test("none on the Arcade itself or outside it", () => {
		expect(arcadeParent("/arcade")).toBeNull();
		expect(arcadeParent("/arcade/")).toBeNull();
		expect(arcadeParent("/leaderboards/arcade")).toBeNull();
		expect(arcadeParent("/arcadefoo/x")).toBeNull();
		expect(arcadeParent("/")).toBeNull();
	});

	test("ignores a trailing slash, query and hash", () => {
		expect(arcadeParent("/arcade/lottery/history/?page=2#top")).toEqual({
			href: "/arcade/lottery",
			label: "Lottery",
		});
	});
});

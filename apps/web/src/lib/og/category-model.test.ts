/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import type { ForumCategoryStats } from "@hype/contracts/forum";

import {
	categoryAbout,
	categoryCard,
	loadCategoryCard,
} from "./category-model";

const category = (
	over: Partial<ForumCategoryStats> = {}
): ForumCategoryStats => ({
	color: "4286f4",
	description: "Help each other play better.",
	icon: "",
	id: "a".repeat(24),
	legacyId: 3,
	name: "Guides",
	priority: 1,
	replies: 3400,
	threads: 120,
	...over,
});

describe("categoryCard", () => {
	test("shows its name, what it is for, its threads and replies", () => {
		expect(categoryCard(category(), "overview")).toEqual({
			alt: "Guides on the titan.tf forum, 120 threads. Help each other play better.",
			art: { kind: "none" },
			facts: [
				{ label: "Threads", value: "120" },
				{ label: "Replies", value: "3,400" },
			],
			kind: "Forum",
			text: "Help each other play better.",
			title: "Guides",
		});
	});

	test("names a feed, but not a search or a player's own list", () => {
		expect(categoryCard(category(), "trending").title).toBe("Guides: Trending");
		expect(categoryCard(category(), "search").title).toBe("Guides");
		expect(categoryCard(category(), "subscribed").title).toBe("Guides");
	});

	test("leaves out an empty description and empty counts", () => {
		const card = categoryCard(
			category({ description: "No description.", replies: 0, threads: 0 }),
			"overview"
		);
		expect(card).toMatchObject({
			alt: "Guides on the titan.tf forum",
			facts: [],
			text: null,
		});
	});

	test("shows without counts from a server that does not send them", () => {
		const { replies: _replies, threads: _threads, ...old } = category();
		expect(categoryCard(old as ForumCategoryStats, "overview").facts).toEqual(
			[]
		);
	});
});

test("categoryAbout drops the stock text", () => {
	expect(categoryAbout({ description: "No description." })).toBeNull();
	expect(categoryAbout({ description: "Trades" })).toBe("Trades");
});

test("categoryAbout reads as plain words, without formatting marks", () => {
	expect(
		categoryAbout({ description: "*IMPORTANT* If there are any bugs." })
	).toBe("IMPORTANT If there are any bugs.");
});

test("an address the page does not have is not read", async () => {
	expect(await loadCategoryCard("nope")).toBeNull();
	expect(await loadCategoryCard("12", "no-such-feed")).toBeNull();
	expect(await loadCategoryCard(undefined)).toBeNull();
});

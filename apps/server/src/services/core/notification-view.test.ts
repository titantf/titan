/// <reference types="bun" />
// The notifications page's combined view (category + year + unread + search)
// as a Mongo filter: always scoped to the caller, search text never a regex.

import { describe, expect, test } from "bun:test";

import { notificationActor, notificationViewQuery } from "./notifications";

const ME = "65f000000000000000000001";

describe("notificationViewQuery", () => {
	test("no view: only the caller's own rows", () => {
		expect(notificationViewQuery(ME, {})).toEqual({ recipientId: ME });
	});

	test("category, year, unread and search combine", () => {
		const q = notificationViewQuery(ME, {
			category: "trading",
			q: "key",
			unread: true,
			year: 2025,
		});
		expect(q.recipientId).toBe(ME);
		expect(q.category).toBe("trading");
		expect(q.read).toBe(false);
		expect(q.createdAt).toEqual({
			$gte: new Date(Date.UTC(2025, 0, 1)),
			$lt: new Date(Date.UTC(2026, 0, 1)),
		});
		const [title, message] = q.$or as { [k: string]: RegExp }[];
		expect(title?.title?.test("New KEY offer")).toBe(true);
		expect(message?.message?.test("a key")).toBe(true);
	});

	test("an unknown category is ignored", () => {
		expect(notificationViewQuery(ME, { category: "nope" }).category).toBe(
			undefined
		);
	});

	test("search text is matched literally, not as a pattern", () => {
		const q = notificationViewQuery(ME, { q: "a.b(c" });
		const [title] = q.$or as { title: RegExp }[];
		expect(title?.title.test("a.b(c")).toBe(true);
		expect(title?.title.test("axb(c")).toBe(false);
	});

	test("the legacy single filter still works; the new fields win", () => {
		expect(notificationViewQuery(ME, { filter: "trading" }).category).toBe(
			"trading"
		);
		expect(
			notificationViewQuery(ME, { category: "forum", filter: "trading" })
				.category
		).toBe("forum");
		expect(notificationViewQuery(ME, { filter: "2024" }).createdAt).toEqual({
			$gte: new Date(Date.UTC(2024, 0, 1)),
			$lt: new Date(Date.UTC(2025, 0, 1)),
		});
	});
});

describe("notificationActor", () => {
	const cards = new Map([
		[ME, { avatar: "", name: "Ana", steamId: "76561198000000001" }],
	]);

	test("a system row has no actor", () => {
		expect(notificationActor(undefined, cards)).toBeNull();
	});

	test("a sender gets their face, name and Steam id", () => {
		expect(notificationActor(ME, cards)).toEqual({
			avatar: null,
			name: "Ana",
			steamId: "76561198000000001",
		});
	});

	test("a sender with no profile left shows as unknown, without a link", () => {
		expect(notificationActor("65f000000000000000000002", cards)).toEqual({
			avatar: null,
			name: null,
			steamId: null,
		});
	});
});

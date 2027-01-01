/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import type { ForumComment } from "@hype/contracts/forum";

import {
	insertAt,
	mapComment,
	pickerRows,
	trayPlace,
	withLike,
} from "./reactions";

const comment = (id: string, replies: ForumComment[] = []): ForumComment => ({
	author: {
		avatar: "",
		badge: null,
		id: "u1",
		name: "Pyro",
		nameColor: "",
		posts: 1,
		steamId: "76561198000000000",
	},
	canDelete: false,
	createdAt: "2026-12-31T10:00:00.000Z",
	html: "<p>hi</p>",
	id,
	legacyId: null,
	liked: false,
	likes: 2,
	parentId: null,
	replies,
});

const like = (one: ForumComment) => withLike(one, true);

describe("a cached comment", () => {
	const list = {
		pageParams: [null],
		pages: [{ items: [comment("a", [comment("b")]), comment("c")] }],
	};

	test("changes where it stands, also as a reply", () => {
		const top = mapComment(list, "c", like) as typeof list;
		expect(top.pages[0]?.items[1]).toMatchObject({ liked: true, likes: 3 });
		const reply = mapComment(list, "b", like) as typeof list;
		expect(reply.pages[0]?.items[0]).toMatchObject({
			id: "a",
			liked: false,
			replies: [{ id: "b", liked: true, likes: 3 }],
		});
		expect(reply.pages[0]?.items[1]).toBe(list.pages[0]?.items[1] as never);
	});

	test("counts a like once, and never under nothing", () => {
		const liked = like(comment("a"));
		expect(like(liked)).toBe(liked);
		expect(withLike(liked, false).likes).toBe(2);
		expect(withLike({ ...liked, likes: 0 }, false).likes).toBe(0);
	});
});

describe("the tray", () => {
	const tray = { height: 52, width: 316 };
	const screen = { top: 24, width: 390 };
	const heart = { height: 44, width: 44, x: 16, y: 400 };

	test("stands over the heart", () => {
		expect(trayPlace(heart, tray, screen)).toEqual({ left: 16, top: 340 });
	});

	test("goes under it at the top of the screen, and stays inside", () => {
		expect(trayPlace({ ...heart, y: 60 }, tray, screen).top).toBe(112);
		expect(trayPlace({ ...heart, x: 330 }, tray, screen).left).toBe(66);
		expect(trayPlace({ ...heart, x: 0 }, tray, screen).left).toBe(8);
	});
});

test("the picker has a line for each name and each row", () => {
	const cells = ["a", "b", "c"].map((key) => ({ key, title: key }));
	const rows = pickerRows(
		[
			{ cells, title: "Mine" },
			{ cells: [], title: "Favourites" },
		],
		2
	);
	expect(rows.map(({ key }) => key)).toEqual(["Mine", "Mine 0", "Mine 2"]);
	expect(rows[2]).toMatchObject({ cells: [{ key: "c" }] });
});

describe("an emoji in a text", () => {
	test("goes where the cursor is, or over what is selected", () => {
		expect(insertAt("ab", { end: 1, start: 1 }, "👍", 10)).toEqual({
			cursor: 3,
			text: "a👍b",
		});
		expect(insertAt("abc", { end: 2, start: 1 }, "👍", 10)?.text).toBe("a👍c");
	});

	test("goes to the end when the box was not touched", () => {
		expect(insertAt("ab", null, "👍", 10)?.text).toBe("ab👍");
		// The text got shorter since.
		expect(insertAt("a", { end: 9, start: 9 }, "👍", 10)?.text).toBe("a👍");
	});

	test("does not fit half", () => {
		expect(insertAt("ab", null, "👍", 3)).toBeNull();
		expect(insertAt("ab", null, "👍", 4)?.text).toBe("ab👍");
	});
});

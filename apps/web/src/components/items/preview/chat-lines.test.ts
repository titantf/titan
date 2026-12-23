/// <reference types="bun" />

/** The chat box of a chat item: the lines titan-chat prints, on the viewer's name. */
import { describe, expect, test } from "bun:test";

import {
	CHAT_WHITE,
	type ChatItem,
	type ChatRun,
	chatScene,
	isChatItem,
	TEAM_BLU,
	TEAM_RED,
} from "./chat-lines";

const NAME = "Pootis";

const words = (runs: readonly ChatRun[] | undefined): string =>
	(runs ?? []).map((r) => r.text).join("");

const lines = (item: ChatItem): ChatRun[][] =>
	chatScene(item, NAME)?.lines ?? [];

const texts = (item: ChatItem): string[] => lines(item).map(words);

/** The colour the viewer's name is written in, on each line. */
const nameColors = (item: ChatItem): (string | undefined)[] =>
	lines(item).map((line) => line.find((r) => r.text.includes(NAME))?.color);

describe("isChatItem", () => {
	test("chat items need a real colour", () => {
		expect(
			isChatItem({ function: "ff8800", name: "x", type: "Chat Dye" })
		).toBe(true);
		expect(isChatItem({ function: "", name: "x", type: "Chat Dye" })).toBe(
			false
		);
		expect(
			isChatItem({ function: "ff8800", name: "x", type: "Name Dye" })
		).toBe(false);
		expect(isChatItem({ function: "ff8800", name: "x", type: "Hat" })).toBe(
			false
		);
	});

	test("a name tag needs words, and a colour of its own", () => {
		const tag = (name: string, fn: string) =>
			isChatItem({ function: fn, name, type: "Name Tag" });
		expect(tag("Name Tag: PRO", "ff8800")).toBe(true);
		expect(tag("Name Tag: PRO", "sweep 7 9EFFEF D1FFD6")).toBe(true);
		expect(tag("Name Tag: #5773f1PRO", "")).toBe(true);
		expect(tag("Name Tag: PRO", "")).toBe(false);
		expect(tag("Name Tag: *", "ff8800")).toBe(false);
	});
});

describe("dyes", () => {
	test("a Chat Dye colours the message, not the name", () => {
		const item = { function: "ff8800", name: "Orange", type: "Chat Dye" };
		expect(nameColors(item)).toEqual([TEAM_RED, TEAM_BLU]);
		expect(lines(item)[0]?.at(-1)?.color).toBe("#ff8800");
	});

	test("a Name Dye shows its RED and its BLU colour", () => {
		const item = {
			function: "AA0000,0000bb",
			name: "Royal",
			type: "Name Dye",
		};
		expect(nameColors(item)).toEqual(["#aa0000", "#0000bb"]);
	});
});

describe("name tags", () => {
	const tag = (name: string, fn = "ff8800"): ChatItem => ({
		function: fn,
		name,
		type: "Name Tag",
	});

	test("stand in front of the name, on both teams", () => {
		expect(texts(tag("Name Tag: PRO"))).toEqual([
			"PRO Pootis : gg",
			"PRO Pootis : gg",
		]);
		expect(nameColors(tag("Name Tag: PRO"))).toEqual([TEAM_RED, TEAM_BLU]);
	});

	test("a tag made with a * reads after the name", () => {
		expect(texts(tag("Name Tag: *is AFK"))[0]).toBe("Pootis is AFK : gg");
	});

	test("colour codes in the name colour the words and never show", () => {
		const item = tag("Name Tag: #5773f1Bl#6a74eea", "5773f1");
		expect(texts(item)[0]).toBe("Bla Pootis : gg");
		expect(lines(item)[0]?.slice(0, 2)).toEqual([
			{ color: "#5773f1", text: "Bl" },
			{ color: "#6a74ee", text: "a" },
		]);
	});

	test("a painted copy shows its paint", () => {
		const solid = {
			...tag("Name Tag: PRO"),
			paint: { key: "x", spec: "FF69B4" },
		};
		expect(lines(solid)[0]?.[0]).toEqual({ color: "#ff69b4", text: "PRO" });
		const spec = "sweep 7 9EFFEF D1FFD6";
		const flowing = { ...tag("Name Tag: PRO"), paint: { key: "x", spec } };
		expect(lines(flowing)[0]?.[0]?.gradient).toBe(spec);
	});
});

describe("text items", () => {
	test("a divider takes the place of the colon", () => {
		expect(
			texts({ function: "#FFD700|»", name: "Arrow", type: "Prefix Divider" })[0]
		).toBe("Pootis » gg");
	});

	test("a spectator's name is white", () => {
		const item = {
			function: "#FFFFFF|AFK",
			name: "AFK",
			type: "Spectator Tag",
		};
		expect(texts(item)).toEqual(["*AFK* Pootis : gg"]);
		expect(nameColors(item)).toEqual([CHAT_WHITE]);
	});

	test("a Dead Tag stands in front of the name", () => {
		const item = { function: "#FFFFFF|RIP", name: "RIP", type: "Dead Tag" };
		expect(texts(item)[0]).toBe("*RIP* Pootis : gg");
		const starred = { ...item, function: "#FFFFFF|*RIP*" };
		expect(texts(starred)[0]).toBe("*RIP* Pootis : gg");
	});

	test("messages keep the name's own colour", () => {
		const team = {
			function: "#FFFFFF|{name} joins {team}",
			name: "Hi",
			type: "Join Team Message",
		};
		expect(texts(team)).toEqual(["Pootis joins BLU"]);
		const leave = {
			function: "#FFFFFF|{name} left",
			name: "Bye",
			type: "Leave Message",
		};
		expect(texts(leave)).toEqual(["Pootis left"]);
		expect(nameColors(leave)).toEqual([TEAM_RED]);
	});
});

test("any other item has no chat box", () => {
	expect(chatScene({ function: "1", name: "Hat", type: "Hat" }, NAME)).toBe(
		null
	);
});

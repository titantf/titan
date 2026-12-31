import { describe, expect, test } from "bun:test";
import type { PartyChatLine } from "@hype/contracts/party-chat";

import {
	chatRows,
	happeningText,
	isChatRead,
	unreadLabel,
} from "./party-chat-model";

const line = (
	id: string,
	name: string,
	more: Partial<PartyChatLine> = {}
): PartyChatLine => ({
	at: `2026-12-26T10:00:0${id}.000Z`,
	author: {
		avatar: "",
		badge: null,
		level: 1,
		levelBucket: 0,
		name,
		nameColor: "",
		steamId: name,
		userId: null,
	},
	id,
	kind: "text",
	mine: false,
	text: "hi",
	...more,
});

describe("chatRows", () => {
	test("messages of one player stay together until something happens", () => {
		const rows = chatRows([
			line("1", "Ana", { kind: "join", text: "" }),
			line("2", "Ana"),
			line("3", "Ana"),
			line("4", "Bo", { kind: "join", text: "" }),
			line("5", "Ana"),
			line("6", "Bo", { mine: true }),
		]);
		expect(
			rows.map((row) =>
				row.kind === "msgs"
					? `${row.side} ${row.author.name} ${row.msgs.length}`
					: `${row.author.name} ${row.text}`
			)
		).toEqual([
			"Ana joined",
			"other Ana 2",
			"Bo joined",
			"other Ana 1",
			"own Bo 1",
		]);
	});

	test("an empty chat has no rows", () => {
		expect(chatRows([])).toEqual([]);
	});
});

test("what happened reads right after a name and after You", () => {
	const text = (
		kind: Parameters<typeof happeningText>[0]["kind"],
		mine: boolean
	) => happeningText({ kind, mine, text: "Decoy" });
	expect(text("pick", false)).toBe("picked Decoy");
	expect(text("lead", true)).toBe("lead the party now");
	expect(text("lead", false)).toBe("leads the party now");
	expect(text("remove", false)).toBe("was removed");
	expect(text("leave", false)).toBe("left");
});

test("the player's own line leaves no message above it unread", () => {
	const pick = line("5", "Ana", { kind: "pick", mine: true });
	expect(isChatRead({ last: "5", unread: 2 }, pick)).toBe(false);
	expect(isChatRead({ last: "5", unread: 0 }, pick)).toBe(true);
	// Just written: the party's next answer names it.
	expect(isChatRead({ last: "4", unread: 0 }, pick)).toBe(true);
	const theirs = line("6", "Bo");
	expect(isChatRead({ last: "5", unread: 0 }, theirs)).toBe(false);
	expect(isChatRead({ last: "6", unread: 0 }, theirs)).toBe(true);
	expect(isChatRead({ last: null, unread: 0 }, undefined)).toBe(true);
});

test("the unread number stays short", () => {
	expect(unreadLabel(3)).toBe("3");
	expect(unreadLabel(42)).toBe("9+");
});

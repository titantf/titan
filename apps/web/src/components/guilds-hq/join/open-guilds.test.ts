import { describe, expect, test } from "bun:test";

import type { BoardRow } from "../types";
import { OPEN_GUILDS_SHOWN, openGuilds } from "./open-guilds";

const row = (
	tag: string,
	joinMode: BoardRow["joinMode"],
	memberCount = 3
): BoardRow => ({
	createdAt: "2026-12-16T00:00:00.000Z",
	guild: { color: "#64748b", emblem: "skull", id: tag, name: tag, tag },
	joinMode,
	memberCount,
	position: 1,
	score: 0,
	seats: 25,
});

const tags = (rows: BoardRow[]) => rows.map((r) => r.guild.tag);

describe("guilds to join now", () => {
	test("open ones first, then the ones that take requests", () => {
		expect(
			tags(
				openGuilds([
					row("ASK", "request"),
					row("INV", "invite"),
					row("OPEN", "open"),
				])
			)
		).toEqual(["OPEN", "ASK"]);
	});

	test("a guild that invited the player comes first, whatever its door", () => {
		const invited = [
			{ ...row("INV", "invite"), position: null },
			{ ...row("FAR", "invite"), position: null },
			row("FULL", "invite", 25),
		];
		const shown = openGuilds(
			[row("OPEN", "open"), row("INV", "invite")],
			invited
		);
		expect(tags(shown)).toEqual(["INV", "FAR", "OPEN"]);
		expect(shown.map((r) => r.position)).toEqual([1, null, 1]);
		const many = Array.from({ length: 9 }, (_, i) => row(`G${i}`, "open"));
		const last = openGuilds(many, [row("G8", "open")]);
		expect(tags(last).slice(0, 2)).toEqual(["G8", "G0"]);
		expect(last).toHaveLength(OPEN_GUILDS_SHOWN);
	});

	test("a full guild is left out, and the list stays short", () => {
		expect(openGuilds([row("FULL", "open", 25)])).toEqual([]);
		const many = Array.from({ length: 9 }, (_, i) => row(`G${i}`, "open"));
		expect(openGuilds(many)).toHaveLength(OPEN_GUILDS_SHOWN);
	});
});

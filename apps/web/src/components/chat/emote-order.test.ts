/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import type { EmoteItem } from "@hype/contracts/chat";

import { orderEmotes } from "./emote-order";

const emote = (name: string, createdAt: string, favourites: number) =>
	({ createdAt, favourites, id: name, name }) as EmoteItem;

// Server order: most favourited first.
const items = [
	emote("zap", "2025-03-01T00:00:00Z", 9),
	emote("Ayy", "2026-01-01T00:00:00Z", 4),
	emote("medic", "2024-05-01T00:00:00Z", 1),
];
const names = (rows: EmoteItem[]) => rows.map((e) => e.name);

describe("orderEmotes", () => {
	test("most favourited keeps the server order", () => {
		expect(names(orderEmotes(items, "popular"))).toEqual([
			"zap",
			"Ayy",
			"medic",
		]);
	});

	test("newest, oldest and name A to Z", () => {
		expect(names(orderEmotes(items, "newest"))).toEqual([
			"Ayy",
			"zap",
			"medic",
		]);
		expect(names(orderEmotes(items, "oldest"))).toEqual([
			"medic",
			"zap",
			"Ayy",
		]);
		expect(names(orderEmotes(items, "name"))).toEqual(["Ayy", "medic", "zap"]);
	});
});

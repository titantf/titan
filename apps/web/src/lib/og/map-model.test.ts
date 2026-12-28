/// <reference types="bun" />

import { describe, expect, mock, test } from "bun:test";
import type { MapDetail } from "@hype/contracts/maps";

mock.module("@/env", () => ({
	ENV: { NEXT_PUBLIC_APP_URL: "https://titan.tf" },
}));

const { mapCard } = await import("./map-model");

const MAP = {
	allTime: { secondsPlayed: 7_203_000, uniquePlayers: 1234 },
	cover: { height: 720, url: "/maps/cover.jpg", width: 1280 },
	creators: [
		{ name: "Scout", profileUrl: null, steamId: null },
		{ name: "Heavy", profileUrl: null, steamId: null },
	],
	description: "Five control points across a dusty canyon.",
	mode: "cp",
	name: "cp_badlands",
	rating: { average: 4.26, count: 31 },
	records: [
		{ at: "2026-01-02T00:00:00.000Z", kind: "longest-round", value: 3725 },
		{ at: "2026-01-02T00:00:00.000Z", kind: "fastest-round", value: 522 },
	],
	shots: [{ height: 0, url: "/maps/a.jpg", width: 0 }],
	title: "Badlands",
} as unknown as MapDetail;

describe("mapCard", () => {
	test("shows the picture, makers, rating, hours and fastest round", () => {
		const card = mapCard(MAP);
		expect(card.title).toBe("Badlands");
		expect(card.kind).toEndWith(" map");
		expect(card.art).toEqual({ kind: "cover", src: "/maps/cover.jpg" });
		expect(card.text).toBe(
			"By Scout and Heavy. Five control points across a dusty canyon."
		);
		expect(card.facts).toEqual([
			{ label: "Rating", value: "4.3 of 5" },
			{ label: "Hours played", value: "2,000" },
			{ label: "Fastest round", value: "8m 42s" },
		]);
		expect(card.alt).toBe(
			"Badlands (cp_badlands), a Team Fortress 2 map by Scout and Heavy, rated 4.3 of 5, 2,000 hours played, on titan.tf."
		);
	});

	test("the newest shot stands in for a missing cover", () => {
		expect(mapCard({ ...MAP, cover: null }).art).toEqual({
			kind: "cover",
			src: "/maps/a.jpg",
		});
	});

	test("a map nobody played yet says since when it is here", () => {
		const card = mapCard({
			...MAP,
			addedAt: "2022-09-14T00:00:00.000Z",
			allTime: { ...MAP.allTime, secondsPlayed: 0 },
			rating: { ...MAP.rating, average: 0, count: 0 },
			records: [],
			rotationServers: 1,
		});
		expect(card.facts).toEqual([
			{ label: "Added", value: "Sep 2022" },
			{ label: "In rotation", value: "1 server" },
		]);
	});

	test("leaves out what is not known", () => {
		const card = mapCard({
			...MAP,
			allTime: { ...MAP.allTime, secondsPlayed: 900 },
			cover: null,
			creators: [],
			description: null,
			mode: "other",
			rating: { ...MAP.rating, average: 0, count: 0 },
			records: [],
			shots: [],
			title: "cp_badlands",
		});
		expect(card.art).toEqual({ kind: "cover", src: null });
		expect(card.facts).toEqual([]);
		expect(card.kind).toBe("Map");
		expect(card.text).toBeNull();
		expect(card.alt).toBe("cp_badlands, a Team Fortress 2 map, on titan.tf.");
	});
});

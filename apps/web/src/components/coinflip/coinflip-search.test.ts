/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import { filterByWords } from "@hype/contracts/search-words";

import { coinflipSearchText } from "./coinflip-search";
import type { CoinflipSummary, PlayerCard } from "./types";

const player = (name: string, steamId: string): PlayerCard => ({
	avatar: "",
	name,
	nameColor: "",
	steamId,
	userId: steamId,
});

const flip = (
	number: number,
	host: PlayerCard,
	items: string[],
	participant: PlayerCard | null = null
): CoinflipSummary => ({
	createdAt: "2026-01-01T00:00:00.000Z",
	ended: false,
	endedAt: null,
	hash: "h",
	host,
	hostItems: items.map((name, i) => ({
		description: "",
		id: `${number}-${i}`,
		image: "",
		name,
		price: 100,
		quality: "Strange",
	})),
	hostSide: 1,
	hostSum: 100,
	id: String(number),
	joinRange: { max: 103, min: 97 },
	number,
	participant,
	participantSide: 2,
	participantSum: 0,
	total: 100,
	winner: null,
	winningSide: null,
});

const flips = [
	flip(12, player("Medic Main", "76561198000000001"), ["Rocket Launcher"]),
	flip(
		345,
		player("Scout", "76561198000000002"),
		["Scattergun"],
		player("Heavy", "76561198000000003")
	),
];

const numbers = (q: string) =>
	filterByWords(flips, q, coinflipSearchText).map((f) => f.number);

describe("coinflipSearchText", () => {
	test("finds by host or participant name", () => {
		expect(numbers("medic")).toEqual([12]);
		expect(numbers("heavy")).toEqual([345]);
	});

	test("finds by SteamID and number", () => {
		expect(numbers("76561198000000002")).toEqual([345]);
		expect(numbers("#12")).toEqual([12]);
	});

	test("finds by item quality and name, any order", () => {
		expect(numbers("launcher strange")).toEqual([12]);
		expect(numbers("strange")).toEqual([12, 345]);
	});

	test("every word must appear", () => {
		expect(numbers("scout rocket")).toEqual([]);
	});
});

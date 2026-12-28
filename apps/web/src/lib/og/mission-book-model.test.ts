/// <reference types="bun" />

import { expect, mock, test } from "bun:test";
import type { MissionBook } from "@hype/contracts/mission-book";

import type { OwnerReads } from "./inventory-model";

mock.module("@/env", () => ({
	ENV: {
		NEXT_PUBLIC_APP_URL: "https://titan.tf",
		SERVER_URL: "http://localhost",
	},
}));

const { loadMissionBook, missionBookCard } = await import(
	"./mission-book-model"
);

const BOOK: MissionBook = {
	extraFinished: 1,
	maps: [],
	owner: {
		avatar: "https://avatars.steamstatic.com/a_full.jpg",
		isOwner: false,
		name: "#ff0000Heavy",
		steamId: "76561198000000001",
	},
	totals: {
		fiveStars: { done: 12, of: 1494 },
		mapChests: { done: 1, of: 300 },
		missions: { done: 40, of: 1494 },
		starChests: { done: 1050, of: 5976 },
	},
};
const OPEN: OwnerReads = { bans: { active: false, items: [], total: 0 } };

test("shows how many missions they finished and their chests", () => {
	expect(missionBookCard(BOOK, OPEN)).toMatchObject({
		alt: "Heavy's MvM Book on titan.tf: 40 of 1,494 missions finished",
		art: {
			kind: "avatar",
			src: "https://avatars.steamstatic.com/a_full.jpg",
		},
		facts: [
			{ label: "5 stars", value: "12" },
			{ label: "Star chests", value: "1,050" },
			{ label: "Map chests", value: "1" },
		],
		person: { name: "Heavy" },
		text: "40 of 1,494 missions finished.",
		title: "MvM Book",
	});
});

test("a banned player and a failed ban read give no card", () => {
	expect(missionBookCard(BOOK, { bans: null })).toBeNull();
	const banned = {
		bans: {
			active: true,
			items: [{ allServers: true, status: "active" }],
			total: 1,
		},
	} as unknown as OwnerReads;
	expect(missionBookCard(BOOK, banned)).toBeNull();
});

test("an address without a player is answered without a read", async () => {
	expect(await loadMissionBook(undefined)).toBeNull();
	expect(await loadMissionBook("me")).toBeNull();
});

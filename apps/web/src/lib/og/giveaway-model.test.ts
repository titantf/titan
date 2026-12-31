/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import type { GiveawayDetail } from "@hype/contracts/casino";

import { giveawayCard, giveawaySeo } from "./giveaway-model";

const player = (id: string, name: string) => ({
	avatar: `https://avatars.steamstatic.com/${id}.jpg`,
	id,
	name,
	nameColor: "",
	steamId: id,
});
const item = (id: string, name: string) => ({
	description: "",
	id,
	image: `/assets/images/items/${name}.png`,
	name,
	price: 5000,
	quality: "Rare",
	type: "Emote",
});
const NOW = new Date("2026-12-22T12:00:00.000Z");

const ACTIVE: GiveawayDetail = {
	clientSeed: "",
	commentCount: 0,
	endedAt: null,
	endsAt: "2026-12-23T09:49:18.033Z",
	entered: false,
	entryCount: 8,
	host: player("a", "Scout"),
	id: "g",
	isHost: false,
	items: [item("1", "wtf"), item("2", "wtf"), item("3", "lul")],
	maxEntries: 0,
	messageHtml: '<p><span class="spoiler">secret</span></p>',
	number: 7,
	postId: null,
	pot: 15_000,
	returnedToHost: false,
	seedValid: null,
	serverSeed: null,
	serverSeedHash: "",
	startedAt: "2026-12-22T09:49:18.033Z",
	status: "active",
	title: "Emotes for all",
	winner: null,
};
const ENDED: GiveawayDetail = {
	...ACTIVE,
	endedAt: "2026-12-23T09:50:00.000Z",
	status: "ended",
	winner: player("b", "Heavy"),
};

describe("giveawayCard", () => {
	test("an active one shows each prize once, the host and when it ends", () => {
		const card = giveawayCard(ACTIVE, NOW);
		expect(card).toMatchObject({
			facts: [
				{ label: "Entries", value: "8" },
				{ label: "Items", value: "3" },
				{ label: "Worth", value: "$150.00" },
			],
			person: { name: "Scout" },
			text: "Ends 23 December, 09:49 UTC.",
			title: "Emotes for all",
		});
		expect(card.art).toEqual({
			items: [
				{ color: "rgb(0 142 193)", src: "/assets/images/items/wtf.png" },
				{ color: "rgb(0 142 193)", src: "/assets/images/items/lul.png" },
			],
			kind: "items",
		});
		expect(JSON.stringify(card)).not.toContain("secret");
	});

	test("says that entries are closed until the winner is drawn", () => {
		const late = new Date("2026-12-23T09:50:00.000Z");
		expect(giveawayCard(ACTIVE, late).text).toBe(
			"Entries closed 23 December, 09:49 UTC."
		);
	});

	test("an ended one names the winner and how many entered", () => {
		expect(giveawayCard(ENDED, NOW).text).toBe(
			"Heavy won. 8 entered. Ended 23 December 2026."
		);
	});

	test("an old one without its entries does not say 0 entered", () => {
		const card = giveawayCard({ ...ENDED, entryCount: 0 }, NOW);
		expect(card.text).toBe("Heavy won. Ended 23 December 2026.");
		expect(card.facts?.map((fact) => fact.label)).toEqual(["Items", "Worth"]);
	});

	test("no winner: the items went back", () => {
		const returned = {
			...ENDED,
			entryCount: 0,
			returnedToHost: true,
			winner: null,
		};
		expect(giveawayCard(returned, NOW).text).toBe(
			"There was no winner, so the items went back to the host. Ended 23 December 2026."
		);
	});
});

test("giveawaySeo is built from the same state", () => {
	expect(giveawaySeo(ACTIVE, NOW)).toEqual({
		description:
			"Giveaway of 3 items worth $150.00 by Scout on titan.tf. Ends 23 December, 09:49 UTC. 8 entries so far.",
		title: "Emotes for all (Giveaway #7)",
	});
	expect(giveawaySeo({ ...ACTIVE, title: "" }, NOW).title).toBe("Giveaway #7");
});

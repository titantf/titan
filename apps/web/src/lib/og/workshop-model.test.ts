/// <reference types="bun" />

import { describe, expect, mock, test } from "bun:test";
import type { ReviewResult, WorkshopDetail } from "@hype/contracts/workshop";
import type { CollectionDetail } from "@hype/contracts/workshop-social";

mock.module("@/env", () => ({
	ENV: { NEXT_PUBLIC_APP_URL: "https://titan.tf" },
}));

const { collectionCard, submissionCard } = await import("./workshop-model");

const AUTHOR = {
	avatar: "https://avatars.steamstatic.com/a.jpg",
	id: "a",
	level: 1,
	name: "Scout",
	nameColor: "",
	steamId: "1",
};
const DETAIL = {
	favouriteCount: 2,
	images: [{ description: "", id: "i", title: "", url: "/workshop/b.png" }],
	mission: null,
	rating: { enough: true, no: 1, percentage: 92, stars: 5, total: 13, yes: 12 },
	submission: {
		author: AUTHOR,
		deleted: false,
		descriptionHtml: '<p>A hat. <span class="spoiler">secret</span></p>',
		id: "65a1b2c3d4e5f60718293a4b",
		itemImage: "",
		itemType: "",
		result: "accepted",
		thumbnail: "/workshop/a.png",
		title: "Bonk hat",
		type: "Item",
		weaponImage: "",
		weaponSlot: "",
	},
	upvotes: 12,
} as unknown as WorkshopDetail;

const withSubmission = (
	more: Partial<WorkshopDetail["submission"]>
): WorkshopDetail => ({
	...DETAIL,
	submission: { ...DETAIL.submission, ...more },
});

describe("submissionCard", () => {
	test("shows the picture, maker and votes", () => {
		const card = submissionCard(DETAIL);
		expect(card).toMatchObject({
			alt: "Bonk hat, an Item by Scout in the workshop with 12 upvotes on titan.tf.",
			art: { kind: "cover", src: "/workshop/a.png" },
			facts: [
				{ label: "Upvotes", value: "12" },
				{ label: "Voted up", value: "92%" },
				{ label: "Favourites", value: "2" },
			],
			kind: "Workshop: Item",
			person: { avatar: AUTHOR.avatar, name: "Scout" },
			title: "Bonk hat",
		});
	});

	test("never shows spoiler text", () => {
		expect(submissionCard(DETAIL)?.text).toContain("A hat.");
		expect(JSON.stringify(submissionCard(DETAIL))).not.toContain("secret");
	});

	test("a name tag's picture is shown whole, its words are the item", () => {
		const art = (itemType: string) =>
			submissionCard(withSubmission({ itemType }))?.art;
		expect(art("Name Tag")).toEqual({ kind: "shot", src: "/workshop/a.png" });
		expect(art("Player Title")).toMatchObject({ kind: "shot" });
		expect(art("Emote")).toMatchObject({ kind: "cover" });
	});

	test("leaves web addresses out of the text", () => {
		const card = submissionCard(
			withSubmission({
				descriptionHtml: "<p>A rap. Music : https://example.com/watch?v=1</p>",
			})
		);
		expect(card?.text).toEndWith("A rap. Music");
	});

	test("only accepted work has a card", () => {
		const waiting: ReviewResult[] = [
			"changes",
			"closed",
			"closed_mod",
			"pending",
		];
		for (const result of waiting) {
			expect(submissionCard(withSubmission({ result }))).toBeNull();
		}
		expect(submissionCard(withSubmission({ deleted: true }))).toBeNull();
	});

	test("leaves out a gone maker and votes nobody gave", () => {
		const card = submissionCard({
			...withSubmission({
				author: { ...AUTHOR, name: "Unknown", steamId: null },
				descriptionHtml: "",
				itemImage: "/assets/images/items/hat.png",
				thumbnail: "",
			}),
			favouriteCount: 0,
			images: [],
			rating: { ...DETAIL.rating, enough: false },
			upvotes: 0,
		});
		expect(card).toMatchObject({
			alt: "Bonk hat, an Item in the workshop on titan.tf.",
			art: { kind: "item", src: "/assets/images/items/hat.png" },
			facts: [],
			person: null,
			text: null,
		});
	});
});

const entry = (
	id: string,
	title: string,
	more: { deleted?: boolean; hidden?: boolean; result?: ReviewResult } = {}
) => ({
	addedAt: "2026-02-01T00:00:00.000Z",
	hidden: more.hidden ?? false,
	submission: {
		deleted: more.deleted ?? false,
		id,
		result: more.result ?? "accepted",
		thumbnail: `/workshop/${id}.png`,
		title,
	},
	submissionId: id,
});
const COLLECTION = {
	collection: {
		author: AUTHOR,
		descriptionHtml: "",
		favouriteCount: 4,
		id: "c",
		title: "Hats",
		visibility: "public",
	},
	items: [
		entry("a", "Bonk hat"),
		entry("b", "Not yet", { result: "pending" }),
		entry("c", "Hidden one", { hidden: true }),
		entry("d", "Sandvich"),
	],
} as unknown as CollectionDetail;

describe("collectionCard", () => {
	test("shows only the accepted submissions", () => {
		expect(collectionCard(COLLECTION)).toMatchObject({
			alt: "Hats, a workshop collection by Scout with 2 submissions on titan.tf.",
			art: {
				items: [{ src: "/workshop/a.png" }, { src: "/workshop/d.png" }],
				kind: "items",
			},
			facts: [
				{ label: "Submissions", value: "2" },
				{ label: "Favourites", value: "4" },
			],
			person: { avatar: AUTHOR.avatar, name: "Scout" },
			text: "Holds Bonk hat and Sandvich.",
			title: "Hats",
		});
	});

	test("no card when unlisted, empty or all waiting", () => {
		expect(
			collectionCard({
				...COLLECTION,
				collection: { ...COLLECTION.collection, visibility: "unlisted" },
			})
		).toBeNull();
		expect(collectionCard({ ...COLLECTION, items: [] })).toBeNull();
		expect(
			collectionCard({ ...COLLECTION, items: COLLECTION.items.slice(1, 3) })
		).toBeNull();
	});
});

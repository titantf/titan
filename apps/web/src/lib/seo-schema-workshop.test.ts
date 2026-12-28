import { describe, expect, mock, test } from "bun:test";
import type { GiveawayDetail } from "@hype/contracts/casino";
import type { CoinflipDetail } from "@hype/contracts/coinflip";
import type { MapDetail } from "@hype/contracts/maps";
import type { TradePost } from "@hype/contracts/trade-posts";
import type { WorkshopDetail } from "@hype/contracts/workshop";
import type { CollectionDetail } from "@hype/contracts/workshop-social";

mock.module("@/env", () => ({
	ENV: { NEXT_PUBLIC_APP_URL: "https://titan.tf" },
}));

const schema = await import("./seo-schema-workshop");

const map = {
	addedAt: "2026-01-02T00:00:00.000Z",
	allTime: { secondsPlayed: 7_200_000, uniquePlayers: 1234 },
	cover: { height: 720, url: "/maps/cover.jpg", width: 1280 },
	creators: [
		{ name: "Valve", profileUrl: null, steamId: null },
		{ name: "Heavy", profileUrl: "/u/1", steamId: "76561198000000001" },
	],
	description: "Five control points across a dusty canyon.",
	mode: "cp",
	name: "cp_badlands",
	rating: { average: 4.26, count: 31 },
	shots: [{ height: 0, url: "/maps/a.jpg", width: 0 }],
	title: "Badlands",
} as unknown as MapDetail;

describe("maps", () => {
	test("description leads with facts then staff text", () => {
		expect(schema.mapDescription(map, "Control Points")).toBe(
			"Badlands (cp_badlands) is a Control Points map by Valve and Heavy on the titan.tf TF2 servers. 2,000 hours played by 1,234 players. Rated 4.3 of 5 by 31 players. Five control points across a dusty canyon."
		);
		const allTime = { ...map.allTime, secondsPlayed: 3600 };
		expect(
			schema.mapDescription({ ...map, allTime }, "Control Points")
		).toContain(" 1 hour played by 1,234 players.");
		expect(
			schema.mapDescription(
				{ ...map, creators: [], mode: "other" } as MapDetail,
				"Other"
			)
		).toStartWith(
			"Badlands (cp_badlands) is a map on the titan.tf TF2 servers."
		);
		expect(
			schema.mapDescription(
				{
					...map,
					allTime: { ...map.allTime, secondsPlayed: 0 },
					creators: [],
					description: null,
					rating: { ...map.rating, count: 0 },
					rotationServers: 2,
				},
				"Control Points"
			)
		).toBe(
			"Badlands (cp_badlands) is a Control Points map on the titan.tf TF2 servers. Added Jan 2026. In the rotation of 2 servers."
		);
		expect(schema.mapTitle(map, "Control Points")).toBe(
			"Badlands (cp_badlands) · Control Points map"
		);
		expect(
			schema.mapTitle({ ...map, mode: "other", title: map.name }, "Other")
		).toBe("cp_badlands · Map");
		// Its kind would be cut in search results.
		expect(
			schema.mapTitle(
				{
					...map,
					mode: "slender",
					name: "slender_claustrophobia_b2",
					title: "Claustrophobia",
				},
				"Slender Fortress"
			)
		).toBe("Claustrophobia (slender_claustrophobia_b2)");
		expect(schema.isThinMap(map)).toBe(false);
		expect(
			schema.isThinMap({
				...map,
				allTime: { ...map.allTime, secondsPlayed: 100 },
				description: " ",
				rating: { ...map.rating, count: 0 },
			} as MapDetail)
		).toBe(true);
	});

	test("node is a TF2 CreativeWork with a rating", () => {
		const node = schema.mapNode(map, "Control Points");
		expect(node["@type"]).toBe("CreativeWork");
		expect(node.url).toBe("https://titan.tf/maps/cp_badlands");
		expect(node.alternateName).toBe("cp_badlands");
		expect(node.aggregateRating).toMatchObject({
			ratingCount: 31,
			ratingValue: 4.26,
		});
		expect(node.isPartOf).toEqual({
			"@type": "VideoGame",
			name: "Team Fortress 2",
		});
		expect(Array.isArray(node.author)).toBe(true);
		const unrated = schema.mapNode(
			{ ...map, rating: { average: 0, count: 0 } } as MapDetail,
			"Control Points"
		);
		expect(unrated.aggregateRating).toBeUndefined();
	});
});

const submission = {
	commentCount: 4,
	favouriteCount: 2,
	images: [{ description: "", id: "i", title: "", url: "/workshop/b.png" }],
	rating: { total: 0 },
	submission: {
		author: { avatar: "", name: "Scout", steamId: "76561198000000002" },
		createdAt: "2026-02-01T00:00:00.000Z",
		deleted: false,
		id: "65a1b2c3d4e5f60718293a4b",
		result: "accepted",
		thumbnail: "/workshop/a.png",
		title: "Bonk hat",
		type: "Item",
		updatedAt: "2026-02-03T00:00:00.000Z",
		views: 90,
	},
	upvotes: 12,
} as unknown as WorkshopDetail;

describe("workshop", () => {
	test("description and node", () => {
		expect(schema.workshopDescription(submission, "A hat.")).toBe(
			"Bonk hat: Item by Scout in the titan.tf workshop, accepted. 12 upvotes, 2 favourites. A hat."
		);
		expect(schema.workshopDescription(submission, "")).toBe(
			"Bonk hat: Item by Scout in the titan.tf workshop, accepted. 12 upvotes, 2 favourites."
		);
		// A title that names its own kind does not say it twice.
		const tag = {
			...submission,
			submission: {
				...submission.submission,
				title: "Name Tag: Bonk",
				type: "Name Tag",
			},
		} as unknown as WorkshopDetail;
		expect(schema.workshopDescription(tag, "")).toStartWith(
			"Name Tag: Bonk by Scout in the titan.tf workshop"
		);
		const node = schema.submissionNode(submission, "A hat.");
		expect(node.url).toBe("https://titan.tf/workshop/65a1b2c3d4e5f60718293a4b");
		expect(node.image).toEqual([
			"https://titan.tf/workshop/a.png",
			"https://titan.tf/workshop/b.png",
		]);
		expect(node.interactionStatistic).toHaveLength(3);
		expect(schema.isHiddenSubmission(submission)).toBe(false);
	});

	test("a coloured title is plain in the node", () => {
		const coloured = {
			...submission,
			submission: { ...submission.submission, title: "#ef8141Bonk hat" },
		} as unknown as WorkshopDetail;
		expect(schema.submissionNode(coloured, "").name).toBe("Bonk hat");
	});

	test("a mission says its map, waves and difficulty", () => {
		const mission = {
			...submission,
			mission: {
				map: "mvm_decoy",
				needsRafmod: true,
				tier: "advanced",
				waveList: [
					{ credits: 400, robots: 12, tanks: 0 },
					{ credits: 600, robots: 20, tanks: 1 },
				],
			},
			submission: {
				...submission.submission,
				result: "changes",
				type: "Mission",
			},
		} as unknown as WorkshopDetail;
		expect(schema.workshopDescription(mission, "Night shift.")).toBe(
			"Bonk hat: Mission by Scout in the titan.tf workshop, waiting for changes. 12 upvotes, 2 favourites. 2 waves on mvm_decoy, Advanced difficulty, needs rafmod. Night shift."
		);
		const node = schema.submissionNode(mission, "Night shift.");
		expect(node.genre).toBe("Mission");
		expect(node.keywords).toBe(
			"Mann vs. Machine, mvm_decoy, Advanced difficulty"
		);
		expect(
			schema.submissionNode(submission, "A hat.").keywords
		).toBeUndefined();
	});

	test("collection lists only visible submissions", () => {
		const detail = {
			collection: {
				author: { avatar: "", name: "Scout", steamId: "1" },
				cover: null,
				createdAt: "2026-02-01T00:00:00.000Z",
				favouriteCount: 1,
				id: "c1",
				title: "#ef8141Hats",
				updatedAt: "2026-02-02T00:00:00.000Z",
			},
			items: [
				{ hidden: false, submission: { id: "a", title: "#ef8141A" } },
				{ hidden: true, submission: { id: "b", title: "B" } },
				{ hidden: false, submission: null },
			],
		} as unknown as CollectionDetail;
		expect(schema.collectionDescription(detail, "")).toBe(
			"Hats: workshop collection by Scout with 1 submission and 1 favourite. Holds A."
		);
		expect(schema.isHiddenCollection(detail)).toBe(false);
		expect(schema.isHiddenCollection({ ...detail, items: [] })).toBe(true);
		const node = schema.collectionPageNode(detail, "x");
		expect(node.name).toBe("Hats");
		expect(node.mainEntity).toMatchObject({
			itemListElement: [
				{ name: "A", position: 1, url: "https://titan.tf/workshop/a" },
			],
			numberOfItems: 1,
		});
	});
});

describe("trade posts", () => {
	const post = {
		has: {
			credits: 500,
			gems: 0,
			items: [
				{ gone: false, item: { name: "Team Captain" } },
				{ gone: true, item: { name: "Gone Hat" } },
				{ gone: false, item: { name: "Bill's Hat" } },
			],
		},
		notes: "Quick trades only.",
		status: "open",
		user: { name: "Heavy" },
		wants: [
			{ amount: null, item: { name: "Earbuds" }, kind: "item" },
			{ amount: null, item: null, kind: "offers" },
		],
	} as unknown as TradePost;

	test("title skips gone items", () => {
		expect(schema.tradePostTitle(post)).toBe(
			"Heavy's trade: Team Captain and 2 more"
		);
		expect(
			schema.tradePostTitle({
				...post,
				has: { credits: 0, gems: 0, items: [] },
			})
		).toBe("Trade post by Heavy");
	});

	test("description says what is offered and wanted", () => {
		expect(schema.tradePostDescription(post)).toBe(
			"Trade post by Heavy on titan.tf: has Team Captain, Bill's Hat and $5.00 credits; wants Earbuds or offers. Quick trades only."
		);
		expect(
			schema.tradePostDescription({ ...post, status: "traded" })
		).toStartWith("Traded. Trade post by Heavy");
	});
});

describe("arcade", () => {
	test("coinflip", () => {
		const cf = {
			coins: 0,
			ended: true,
			host: { name: "Heavy" },
			hostItems: [{ name: "A" }],
			number: 12,
			participant: { name: "Scout" },
			participantItems: [{ name: "B" }, { name: "C" }],
			total: 1234,
			winner: { name: "Scout" },
		} as unknown as CoinflipDetail;
		expect(schema.coinflipDescription(cf)).toBe(
			"Coinflip #12 on titan.tf: Heavy against Scout for $12.34 credits in 3 items, won by Scout."
		);
		expect(
			schema.coinflipDescription({
				...cf,
				coins: 25,
				hostItems: [],
				participantItems: [],
				total: 0,
			})
		).toBe(
			"Coinflip #12 on titan.tf: Heavy against Scout for 50 Lucky Coins, won by Scout."
		);
	});

	test("giveaway", () => {
		const giveaway = {
			endedAt: null,
			endsAt: "2026-12-20T00:00:00.000Z",
			entryCount: 1,
			host: { name: "Heavy" },
			items: [{ name: "A" }, { name: "B" }],
			pot: 250,
			status: "active",
			winner: null,
		} as unknown as GiveawayDetail;
		expect(
			schema.giveawayDescription(giveaway, () => "20 Dec 2026", "Good luck!")
		).toBe(
			"Giveaway by Heavy on titan.tf: 2 items worth $2.50 credits, 1 entry, ends 20 Dec 2026. Good luck!"
		);
	});
});

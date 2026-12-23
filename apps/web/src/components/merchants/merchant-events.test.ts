import { describe, expect, test } from "bun:test";
import type { MarketPulse } from "@hype/contracts/market-browse";
import type { SupplyOffer, SupplyPage } from "@hype/contracts/supply";

import { sampleHub } from "@/components/contracts-hub/sample-hub";
import {
	type BankFacts,
	bankNews,
	contractsNews,
	marketNews,
	supplyNews,
	untilLabel,
} from "./merchant-events";

const NOW = Date.parse("2026-12-19T12:00:00.000Z");
const iso = (offset: number) => new Date(NOW + offset).toISOString();

function offer(patch: Partial<SupplyOffer>): SupplyOffer {
	return {
		bought: 0,
		compareAtPrice: null,
		currency: "credits",
		deliveryHours: 0,
		endsAt: null,
		exclusive: true,
		id: "offer",
		items: [],
		limitPeriod: "offer",
		perPlayerLimit: null,
		pitch: "",
		price: 499,
		rotation: null,
		soldOutAt: null,
		sort: 0,
		startsAt: iso(-3_600_000),
		state: "live",
		stock: null,
		title: "Mann Co. Supply Crate Key",
		...patch,
	};
}

function supply(offers: SupplyOffer[], patch: Partial<SupplyPage> = {}) {
	return {
		now: iso(0),
		offers,
		rotation: { deals: true, drop: true, nextAt: iso(5 * 3_600_000) },
		waiting: null,
		...patch,
	} satisfies SupplyPage;
}

describe("untilLabel", () => {
	test("rounds to the unit that reads best", () => {
		expect(untilLabel(20_000)).toBe("under a minute");
		expect(untilLabel(60_000)).toBe("1 minute");
		expect(untilLabel(45 * 60_000)).toBe("45 minutes");
		expect(untilLabel(5 * 3_600_000)).toBe("5 hours");
		expect(untilLabel(3 * 86_400_000)).toBe("3 days");
	});
});

describe("supplyNews", () => {
	test("today's drop, a deal, the viewer's crates, the restock", () => {
		const news = supplyNews(
			supply(
				[
					offer({ id: "drop", rotation: "drop", title: "Bill's Hat" }),
					offer({
						compareAtPrice: 1000,
						id: "deal",
						price: 750,
						rotation: "deal",
						title: "Team Captain",
					}),
				],
				{ waiting: { count: 2, nextDeliverAt: iso(90 * 60_000) } }
			)
		);
		expect(news.map((n) => n.event)).toEqual([
			"dailyDrop",
			"deal",
			"delivery",
			"restock",
		]);
		expect(news[1]?.values).toEqual({
			item: "Team Captain",
			percent: "25",
			price: "$7.50 credits",
			was: "$10.00 credits",
		});
		expect(news[2]?.values).toEqual({ count: "2", time: "2 hours" });
		expect(news[3]?.values).toEqual({ time: "5 hours" });
	});

	test("a drop running low or sold out, gems priced in gems", () => {
		const low = offer({
			id: "drop",
			rotation: "drop",
			stock: { remaining: 3, total: 20 },
		});
		expect(supplyNews(supply([low]))[0]).toMatchObject({
			event: "dropLow",
			values: { left: "3" },
		});
		const out = offer({ id: "drop", rotation: "drop", state: "sold_out" });
		expect(supplyNews(supply([out])).map((n) => n.event)).toEqual([
			"dropSoldOut",
			"empty",
			"restock",
		]);
		const gems = offer({
			compareAtPrice: 500,
			currency: "gems",
			price: 400,
			rotation: "deal",
		});
		expect(supplyNews(supply([gems]))[0]?.values.price).toBe("400 gems");
	});

	test("a shelf that is off says nothing about its offers", () => {
		const news = supplyNews(
			supply([offer({ rotation: "drop" })], { rotation: null })
		);
		expect(news).toEqual([]);
	});
});

const item = (name: string, id = name) => ({
	description: "",
	id,
	image: "",
	legacyId: null,
	name,
	price: 0,
	quality: "Unique",
	type: "Hat",
});

describe("marketNews", () => {
	const pulse: MarketPulse = {
		facts: { forSale: 120, items: 40, openOrders: 8, sold24h: 31 },
		justListed: [
			{
				createdAt: iso(-60_000),
				forItems: false,
				id: "l1",
				item: item("Ghastly Gibus"),
				price: 250,
			},
			{
				createdAt: iso(-1000),
				forItems: true,
				id: "l2",
				item: item("Swap"),
				price: null,
			},
		],
		mostTraded: [
			{
				item: item("Earbuds"),
				median24h: 900,
				minPrice: 950,
				volume24h: 6,
			},
		],
		ticker: [
			{
				approximate: false,
				id: "s1",
				item: item("Old"),
				price: 100,
				soldAt: iso(-90_000),
			},
			{
				approximate: false,
				id: "s2",
				item: item("#cf6a32Strange Scattergun"),
				price: 1234,
				soldAt: iso(-10_000),
			},
			{
				approximate: true,
				id: "s3",
				item: item("Rebuilt"),
				price: 5,
				soldAt: iso(0),
			},
		],
		wanted: [
			{ item: item("Max's Head"), minPrice: null, topOrder: 5000, wanted: 3 },
		],
	};

	test("the newest exact sale and credit listing, plain names", () => {
		const news = marketNews(pulse);
		expect(news.map((n) => n.event)).toEqual([
			"sale",
			"listed",
			"hot",
			"wanted",
			"busy",
		]);
		expect(news[0]?.values).toEqual({
			item: "Strange Scattergun",
			price: "$12.34 credits",
		});
		expect(news[1]?.values.item).toBe("Ghastly Gibus");
		expect(news[3]?.values).toEqual({
			count: "3",
			item: "Max's Head",
			price: "$50.00 credits",
		});
	});

	test("a market with no sales is quiet", () => {
		const quiet = marketNews({
			facts: { forSale: 4, items: 2, openOrders: 0, sold24h: 0 },
			justListed: [],
			mostTraded: [],
			ticker: [],
			wanted: [],
		});
		expect(quiet).toEqual([
			{ event: "quiet", key: "quiet:4", values: { forSale: "4" } },
		]);
	});
});

describe("bankNews", () => {
	const bank = (
		wallets: Partial<BankFacts["wallets"]>,
		statuses: BankFacts["recent"][number]["status"][] = []
	): BankFacts => ({
		recent: statuses.map((status, index) => ({
			amount: 1,
			date: iso(-index * 60_000),
			gemsSpent: 0,
			id: `order-${index}`,
			invoice: null,
			priceCents: 0,
			status,
			txHash: "",
			type: "Withdraw Gems",
		})),
		wallets: { credits: 0, gems: 0, luckycoins: 0, xp: 0, ...wallets },
	});

	test("a visitor is asked to sign in", () => {
		expect(bankNews(null).map((n) => n.event)).toEqual(["signedOut"]);
	});

	test("an open order first, then credits and gems", () => {
		const news = bankNews(
			bank({ credits: 1234, gems: 250 }, ["delivered", "pending"])
		);
		expect(news).toEqual([
			{ event: "waiting", key: "waiting:order-1", values: {} },
			{
				event: "credits",
				key: "credits:1234",
				values: { credits: "$12.34 credits" },
			},
			{ event: "gems", key: "gems:250", values: { gems: "250 gems" } },
		]);
	});

	test("finished orders are no news, one gem is one gem", () => {
		const news = bankNews(
			bank({ gems: 1 }, ["delivered", "cancelled", "refunded", "failed"])
		);
		expect(news.map((n) => n.values)).toEqual([{ gems: "1 gem" }]);
	});

	test("only a wallet with nothing in it is empty", () => {
		expect(bankNews(bank({ xp: 900 })).map((n) => n.event)).toEqual(["empty"]);
		expect(bankNews(bank({ luckycoins: 5 }))).toEqual([]);
	});
});

describe("contractsNews", () => {
	test("visitors hear about a job, then to sign in", () => {
		const hub = sampleHub(NOW, "signed-out");
		const news = contractsNews(hub, new Set());
		expect(news.map((n) => n.event)).toEqual([
			"newContract",
			"signedOut",
			"restock",
		]);
		const [job] = news;
		expect(job?.seen).toBeString();
		expect(job?.values.name).not.toBe("");
		expect(job?.values.reward).not.toBe("");
	});

	test("a contract already told about is not new", () => {
		const hub = sampleHub(NOW, "signed-out");
		const seen = new Set(hub.contracts.map((c) => c.id));
		expect(contractsNews(hub, seen).map((n) => n.event)).toEqual([
			"signedOut",
			"restock",
		]);
	});

	test("a signed-in player hears about his own contracts first", () => {
		const hub = sampleHub(NOW, "busy");
		const events = contractsNews(hub, new Set()).map((n) => n.event);
		expect(events).not.toContain("signedOut");
		expect(events.at(-1)).toBe("restock");
		for (const event of events) {
			expect([
				"claimReady",
				"overdue",
				"deadline",
				"newContract",
				"restock",
			]).toContain(event);
		}
	});
});

// Sample data for the market item preview page (/market-preview). Made-up
// item, players, prices and sales: nothing here comes from the live market.
import type {
	Listing,
	MarketItem,
	MarketUser,
} from "@/components/market/types";

import {
	DAY_MS,
	HOUR_MS,
	type PriceRange,
	percentChange,
} from "./price-history";
import type {
	BuyOrderBook,
	MarketSummary,
	MarketViewer,
	PriceHistory,
	SaleRecord,
	ViewerState,
} from "./types";

export type SampleState = "busy" | "listings" | "new" | "signed-out";

type PricePoint = PriceHistory["points"][number];

export interface SampleMarket {
	book: BuyOrderBook;
	history: Record<PriceRange, PriceHistory>;
	item: MarketItem;
	listings: Listing[];
	sales: SaleRecord[];
	summary: MarketSummary;
	viewer: MarketViewer | null;
	/** What the viewer can do (signed out: none). */
	viewerState: ViewerState | undefined;
}

/**
 * Small seeded generator (Lehmer), so the server and the browser draw the
 * same data.
 */
function seeded(seed: number) {
	let state = seed % 2_147_483_647;
	return () => {
		state = (state * 48_271) % 2_147_483_647;
		return state / 2_147_483_647;
	};
}

const ITEM: MarketItem = {
	description:
		"Sample item. A burst of stars and smoke around your taunt, for every class.",
	id: "sample-showstopper",
	image: "images/items/taunt_effect_3.png",
	legacyId: null,
	name: "Showstopper Taunt Effect",
	price: 1500,
	quality: "Legendary",
	type: "Taunt Effect",
};

const SELLERS = [
	"Mika",
	"Dustbowl Dan",
	"rocketjumper",
	"Heavy Lunch",
	"Pyrovision",
	"Granary Gran",
	"two cities",
	"Ubersaw Una",
];

const seller = (name: string, index: number): MarketUser => ({
	avatar: `/demo/avatars/0${index % 8}.svg`,
	legacyId: null,
	name,
	nameColor: "",
	steamId: `7656119800000${index}`,
	userId: `sample-seller-${index}`,
});

const VIEWER: MarketViewer = { credits: 4200, userId: "sample-viewer" };

const iso = (time: number) => new Date(time).toISOString();

/** A bucket with its price spread (low and high around the median). */
const point = (
	t: number,
	price: number,
	volume: number,
	spread: number
): PricePoint => ({
	high: Math.round(price + spread),
	low: Math.round(price - spread),
	median: Math.round(price),
	t: iso(t),
	volume,
});
const median = (values: number[]) => {
	const sorted = values.toSorted((a, b) => a - b);
	return sorted[Math.floor(sorted.length / 2)] ?? 0;
};

const DAYS = 540;

/** Daily buckets: a slow climb, weekend crowds and one event spike. */
function dailyPoints(now: number, rand: () => number): PricePoint[] {
	const today = Math.floor(now / DAY_MS) * DAY_MS;
	const points: PricePoint[] = [];
	let price = 880;
	for (let d = DAYS; d >= 0; d -= 1) {
		const t = today - d * DAY_MS;
		const event = Math.exp(-(((d - 31) / 9) ** 2)) * 420;
		const target = 900 + (DAYS - d) * 0.62 + event;
		price += (target - price) * 0.18 + (rand() - 0.5) * 70;
		const weekend = [0, 6].includes(new Date(t).getUTCDay()) ? 1.7 : 1;
		const volume = Math.floor(
			(2 + rand() * 9 + event / 22) * weekend * (0.4 + (DAYS - d) / DAYS)
		);
		// A day without a sale has no bucket.
		if (volume > 0 && !(d > 380 && rand() < 0.25)) {
			points.push(point(t, price, volume, 25 + rand() * 60));
		}
	}
	return points;
}

/** Hourly buckets of the last 7 days, around the daily level. */
function hourlyPoints(
	now: number,
	daily: PricePoint[],
	rand: () => number
): PricePoint[] {
	const points: PricePoint[] = [];
	const level = new Map(daily.map((p) => [Date.parse(p.t), p.median]));
	let drift = 0;
	for (let h = 7 * 24; h >= 0; h -= 1) {
		const t = now - h * HOUR_MS;
		const base =
			level.get(Math.floor(t / DAY_MS) * DAY_MS) ?? daily.at(-1)?.median ?? 0;
		drift = drift * 0.8 + (rand() - 0.5) * 46;
		const busy = Math.sin(((new Date(t).getUTCHours() - 8) / 24) * Math.PI * 2);
		const volume = Math.floor(rand() * 2.2 + Math.max(0, busy) * 2.4);
		if (volume > 0) {
			points.push(point(t, base + drift, volume, 10 + rand() * 30));
		}
	}
	return points;
}

/** A sample market for one item at `now` (pass the same value on both sides). */
export function sampleMarket(now: number, state: SampleState): SampleMarket {
	const rand = seeded(20_261_130);
	const daily = dailyPoints(now, rand);
	const hourly = hourlyPoints(now, daily, rand);
	const fresh = state === "new";
	const range = (key: PriceRange, points: PricePoint[]): PriceHistory => ({
		bucket: key === "7d" ? "hour" : "day",
		points: fresh ? [] : points,
		range: key,
	});
	const history: Record<PriceRange, PriceHistory> = {
		"30d": range("30d", daily.slice(-30)),
		"7d": range("7d", hourly),
		all: range("all", daily),
	};
	const last = hourly.at(-1)?.median ?? 1240;

	const sales: SaleRecord[] = fresh
		? []
		: Array.from({ length: 12 }, (_, i) => ({
				approximate: false,
				counted: true,
				forItems: false,
				id: `sample-sale-${i}`,
				price: Math.round(last + (rand() - 0.5) * 130),
				soldAt: iso(now - Math.round((i * 47 + rand() * 30 + 4) * 60_000)),
				// Every third sale went to a standing buy order.
				viaBuyOrder: i % 3 === 2,
			}));

	const prices = (fresh ? [1500, 1650] : [0, 25, 40, 90, 150, 150, 260, 410])
		.map((extra, i) => (fresh ? extra : Math.round(last + 30 + extra + i)))
		.sort((a, b) => a - b);
	const listings: Listing[] = prices.map((price, i) => ({
		createdAt: iso(now - Math.round((0.4 + i * 5.3 + rand() * 3) * HOUR_MS)),
		forItems: false,
		id: `sample-listing-${i}`,
		item: ITEM,
		legacyId: null,
		price,
		// The fourth listing is the viewer's own.
		seller:
			i === 3 && !fresh
				? { ...seller("You", 7), userId: VIEWER.userId }
				: seller(SELLERS[i % SELLERS.length] ?? "Player", i),
		viewerCanFulfil: false,
		wants: [],
	}));

	const levels = fresh
		? []
		: [3, 7, 12, 5, 21, 9].map((quantity, i) => ({
				price: Math.round((last - 45 - i * 55) / 5) * 5,
				quantity,
			}));
	const wanted = levels.reduce((sum, o) => sum + o.quantity, 0);
	const topOrder = levels[0]?.price ?? null;

	const day = hourly.filter((p) => Date.parse(p.t) > now - DAY_MS);
	const weekAgo = hourly[0]?.median ?? last;
	const medianOf = (points: PricePoint[]) =>
		fresh || points.length === 0 ? null : median(points.map((p) => p.median));
	const volumeOf = (points: PricePoint[]) =>
		fresh ? 0 : points.reduce((sum, p) => sum + p.volume, 0);
	const signedIn = state !== "signed-out";
	return {
		book: { levels, orders: levels.length, wanted },
		history,
		item: ITEM,
		listings,
		sales,
		summary: {
			change7dPct: fresh ? null : percentChange(weekAgo, last),
			lowestListing:
				listings.find((l) => l.seller.userId !== VIEWER.userId)?.price ?? null,
			median7d: medianOf(hourly),
			median24h: medianOf(day),
			orderCount: levels.length,
			ordersWanted: wanted,
			topOrder,
			volume7d: volumeOf(hourly),
			volume24h: volumeOf(day),
		},
		viewer: signedIn ? VIEWER : null,
		// The viewer owns one copy and could sell it into the top buy order.
		viewerState: signedIn
			? {
					myOrder: null,
					owned: fresh ? 0 : 1,
					sellInventoryItemId: fresh ? null : "sample-inventory-0",
					sellMarks: fresh ? null : { shiny: false, unusual: false },
					sellNow: fresh ? null : topOrder,
				}
			: undefined,
	};
}

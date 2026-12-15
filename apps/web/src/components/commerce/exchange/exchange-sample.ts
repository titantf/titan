// What the exchange dashboard's skeletons are measured from while the real
// wallets, profit, history and metal desk load. Layout only: Skullet lays
// each part out unseen from it and draws bars and blocks in its place, so
// none of it is ever shown.

import { sampleOffer } from "@/components/market/market-sample";
import type { TradeOffer } from "@/components/market/types";

import { many, SOME_TIME } from "../commerce-sample";
import type {
	CursorPage,
	LedgerChart,
	LedgerItem,
	MetalDesk,
	ProfitCurrency,
	ProfitReport,
	WalletsOverview,
} from "./types";

/** `count` wallet history rows. */
export const sampleLedger = (count: number): LedgerItem[] =>
	many(count, (index) => ({
		balanceAfter: 125_000,
		createdAt: SOME_TIME,
		currency: "credits",
		delta: 1000,
		group: "shop",
		href: null,
		id: `sample-ledger-${index}`,
		reason: "shop.buy",
		text: "Bought an item in the shop",
	}));

/** The dashboard's latest activity. */
export const SAMPLE_RECENT_LEDGER: CursorPage<LedgerItem> = {
	items: sampleLedger(8),
	nextCursor: null,
};

/** The ledger chart: 30 days. */
export const SAMPLE_LEDGER_CHART: LedgerChart = {
	currency: "credits",
	days: many(30, (day) => ({
		balance: 100_000 + day * 1000,
		date: `2026-11-${String(day + 1).padStart(2, "0")}`,
		in: 1000,
		out: 0,
	})),
};

/** The four wallets with a 30 day line each. */
export const SAMPLE_WALLETS: WalletsOverview = {
	days: 30,
	wallets: (["credits", "gems", "luckycoins", "tokens"] as const).map(
		(currency) => ({
			balance: 125_000,
			change24h: 1000,
			currency,
			series: many(30, (day) => 100_000 + day * 1000),
		})
	),
};

function sampleProfit(currency: "credits" | "gems"): ProfitCurrency {
	return {
		currency,
		groups: (["market", "shop", "rewards"] as const).map((group) => ({
			group,
			in: 5000,
			net: 2500,
			out: 2500,
		})),
		in: 15_000,
		net: 7500,
		out: 7500,
		previousNet: 5000,
		trading: {
			marketPurchases: 2500,
			marketSales: 5000,
			net: 2500,
			tradesPaid: 0,
			tradesReceived: 0,
		},
	};
}

/** Seven days with some activity in both shown currencies. */
export const SAMPLE_PROFIT: ProfitReport = {
	currencies: [sampleProfit("credits"), sampleProfit("gems")],
	entries: 12,
	from: SOME_TIME,
	range: "7d",
	to: SOME_TIME,
};

/** Both trade offer boxes of the gifts panel: a gift each way. */
export const SAMPLE_GIFT_OFFERS: {
	received: CursorPage<TradeOffer>;
	sent: CursorPage<TradeOffer>;
} = {
	received: { items: [sampleOffer(0, true)], nextCursor: null },
	sent: {
		items: [{ ...sampleOffer(1, true), role: "sender" }],
		nextCursor: null,
	},
};

/** The metal desk with no order waiting and the usual packs. */
export const SAMPLE_METAL_DESK: MetalDesk = {
	creditPackages: many(2, (index) => ({
		creditsCents: 10_000 * (index + 1),
		refined: 10 * (index + 1),
	})),
	gemsPerRefined: 100,
	last: null,
	maxRefined: 100,
	order: null,
	tradeUrl: "https://steamcommunity.com/tradeoffer/new/",
	ttlHours: 24,
};

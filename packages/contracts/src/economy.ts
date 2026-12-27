// The whole economy for staff (GET /api/admin/economy, /admin/commerce/economy):
// what every player holds, by country, and where XP and each currency came
// from and went over a time range. Amounts: credits in cents, the rest whole.
// No imports beyond types (zod-free): client components read these.
import type { LedgerCurrency, LedgerGroup } from "./ledger";

export const ECONOMY_RANGES = ["24h", "7d", "30d", "all"] as const;
export type EconomyRange = (typeof ECONOMY_RANGES)[number];

export const ECONOMY_RANGE_LABELS: Record<EconomyRange, string> = {
	"24h": "Last 24 hours",
	"30d": "Last 30 days",
	"7d": "Last 7 days",
	all: "Since the ledger began",
};

/** The country filter value of players with no country on their profile. */
export const UNKNOWN_COUNTRY = "Unknown";

/** One amount per currency. */
export type EconomyAmounts = Record<LedgerCurrency, number>;

/** One currency held by a place (the world or a country). */
export interface EconomyHolding {
	currency: LedgerCurrency;
	/** Players holding more than 0 at the snapshot. */
	holders: number;
	/** Held now: the snapshot plus every ledger row since it. */
	total: number;
}

export interface EconomyHolder {
	avatar: string;
	/** Balance at the snapshot. */
	balance: number;
	country: string;
	name: string;
	/** Empty for an account that is gone. */
	steamId: string;
	userId: string;
}

export interface EconomyCountry {
	country: string;
	/** What came in and went out in the range, selected currency. */
	in: number;
	net: number;
	out: number;
	players: number;
	/** Held now, selected currency. */
	total: number;
}

export interface EconomyFlowGroup {
	group: LedgerGroup;
	in: number;
	net: number;
	out: number;
}

export interface EconomyFlowReason {
	entries: number;
	group: LedgerGroup;
	in: number;
	net: number;
	out: number;
	reason: string;
	/** The ledger's plain sentence for the reason. */
	text: string;
}

/** GET /api/admin/economy?range&currency&country */
export interface EconomyOverview {
	/** Every country, the most held (selected currency) first. */
	countries: EconomyCountry[];
	/** null: the whole world. */
	country: string | null;
	currency: LedgerCurrency;
	flows: {
		/** Ledger rows in the range. */
		entries: number;
		/** "Rewards", "Shop"…: what came in and went out per kind. */
		groups: EconomyFlowGroup[];
		in: number;
		net: number;
		out: number;
		/** Players with a row in the range. */
		players: number;
		/** The 25 reasons that moved the most, in plus out. */
		reasons: EconomyFlowReason[];
	};
	/** Start of the range; null for "all". */
	from: string | null;
	holdings: EconomyHolding[];
	/** Players in the place at the snapshot. */
	players: number;
	range: EconomyRange;
	/** When every profile was last read (holdings and top holders). */
	snapshotAt: string;
	/** Ten biggest holders of the selected currency, at the snapshot. */
	top: EconomyHolder[];
}

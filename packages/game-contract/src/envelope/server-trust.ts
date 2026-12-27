// What a game server may do (§9.2): the capability classes events declare,
// the trust tiers of a server, and the capabilities and value-flow budgets a
// tier grants unless an admin overrides them.
import { z } from "zod";

import { DEAREST_ORDER_CENTS } from "../domains/store/consumables";

/** Capability classes (§9.2). Every event type declares exactly one. */
export const EVENT_CLASSES = [
	"session",
	"progress",
	"settings",
	"social",
	"value",
	"casino",
	"admin",
	"sso",
	"debug",
] as const;
export type EventClass = (typeof EVENT_CLASSES)[number];
export const EventClassSchema = z.enum(EVENT_CLASSES);

/** Trust tiers of a game server (§9.2). */
export const TRUST_TIERS = ["official", "community", "dev"] as const;
export type Trust = (typeof TRUST_TIERS)[number];
export const TrustSchema = z.enum(TRUST_TIERS);

/** Classes every tier gets: the player's own session, progress, settings and social events. */
const PLAYER_CLASSES = [
	"session",
	"progress",
	"settings",
	"social",
] as const satisfies readonly EventClass[];
/** Classes that move value (credits, items, stakes). */
const VALUE_CLASSES = [
	"value",
	"casino",
] as const satisfies readonly EventClass[];

/** Capabilities a server gets from its tier unless an admin overrides them. */
export const DEFAULT_CAPABILITIES: Readonly<
	Record<Trust, readonly EventClass[]>
> = {
	community: [...PLAYER_CLASSES],
	dev: [...PLAYER_CLASSES, ...VALUE_CLASSES, "debug"],
	official: [...PLAYER_CLASSES, ...VALUE_CLASSES, "admin", "sso"],
};

/**
 * Value-flow budgets per server and hour (§9.2). 0 = nothing allowed. The
 * same limits also bind per rolling 24 h at `BUDGET_DAILY_HOURS` × the hourly
 * value, and an alert is raised at `BUDGET_WARN_FRACTION` of either.
 */
export interface ServerBudgets {
	/** Battle-pass XP granted. */
	battlepassXpOut: number;
	/** Credits (cents) granted to players by the server's events. */
	creditsOutCents: number;
	/** Credits (cents) taken from players by fees and casino stakes. */
	creditsSpentCents: number;
	/** Gems granted. */
	gemsOut: number;
	/** Gems players paid for store items (#233). */
	gemsSpent: number;
	/** Inventory rows destroyed (consumed, used, sold, deleted). */
	itemsDestroyed: number;
	/** Items granted. */
	itemsOut: number;
	/** Level-ups caused. */
	levelUps: number;
	/** Lucky coins granted (spent on website lotteries and safes). */
	luckycoinsOut: number;
	/** Users created by `ensureGamePlayer`. */
	newUsers: number;
	/** Credits (cents) moved between players (bounties, duels, …). */
	p2pTransfersCents: number;
	/** Credits (cents) players paid for store items (`store.purchase`). */
	storeSpentCents: number;
	/** Tokens granted. */
	tokensOut: number;
	/** XP (leaderboard score) granted. */
	xpOut: number;
}

/**
 * Plain words for each budget field, for staff alerts and admin views
 * (#1134: alerts named the raw field). `money`: the amounts are credits in
 * cents (shown like the site, "$4,740.25"); otherwise a plain count.
 */
export const BUDGET_FIELD_TEXT: Readonly<
	Record<keyof ServerBudgets, { label: string; money: boolean }>
> = {
	battlepassXpOut: { label: "battle pass XP given to players", money: false },
	creditsOutCents: {
		label: "credits given to players (rewards, refunds, sales)",
		money: true,
	},
	creditsSpentCents: {
		label: "credits players spent on fees and stakes",
		money: true,
	},
	gemsOut: { label: "gems given to players", money: false },
	gemsSpent: { label: "gems players spent in the store", money: false },
	itemsDestroyed: {
		label: "items used up, sold or deleted",
		money: false,
	},
	itemsOut: { label: "items given to players", money: false },
	levelUps: { label: "level-ups", money: false },
	luckycoinsOut: { label: "lucky coins given to players", money: false },
	newUsers: { label: "new player accounts created", money: false },
	p2pTransfersCents: {
		label:
			"player-to-player transfers (bounties, coinflips and other duels, jackpots, player contract payouts)",
		money: true,
	},
	storeSpentCents: {
		label: "credits players spent in the store",
		money: true,
	},
	tokensOut: { label: "tokens given to players", money: false },
	xpOut: { label: "XP given to players", money: false },
};

/** Daily (rolling 24 h) budget = this many hours at the hourly limit. */
export const BUDGET_DAILY_HOURS = 8;
/** Fraction of an hourly or daily budget at which admins are alerted. */
export const BUDGET_WARN_FRACTION = 0.8;

/**
 * Hourly amounts that are unusual long before the limit is near (the rolling
 * day: `BUDGET_DAILY_HOURS` times this). Going over one pages the admins and
 * stops nothing. Store orders need a limit far above normal use (one order can
 * cost `DEAREST_ORDER_CENTS`), so a leaked server key is noticed here: above
 * the busiest real hour on any server ($1,700,472.91, 22 Dec 2026). Credits
 * given out: $40,000, twice the busiest real hour ($19,999.04, 24 Dec 2026,
 * #1945). Gems spent: 50,000, worth $15,000 at the site's gem rate (#233).
 * A level at or above `BUDGET_WARN_FRACTION` of a server's own limit
 * is not used: that server gets the normal warning, which pages nobody.
 */
export const BUDGET_UNUSUAL: Readonly<Partial<ServerBudgets>> = {
	creditsOutCents: 4_000_000,
	gemsSpent: 50_000,
	storeSpentCents: 200_000_000,
};

/** Store spending of a very busy hour, without the dearest orders. */
const STORE_BUSY_HOUR_CENTS = 250_000_000;
/** Dearest orders that still fit on top of a very busy hour. */
const STORE_DEAREST_ORDERS = 3;

const COMMUNITY_BUDGETS: ServerBudgets = {
	battlepassXpOut: 50_000,
	creditsOutCents: 200_000,
	creditsSpentCents: 0,
	gemsOut: 2000,
	gemsSpent: 0,
	itemsDestroyed: 0,
	itemsOut: 200,
	levelUps: 200,
	luckycoinsOut: 2000,
	newUsers: 10,
	p2pTransfersCents: 0,
	storeSpentCents: 0,
	tokensOut: 0,
	xpOut: 5_000_000,
};

export const DEFAULT_BUDGETS: Readonly<Record<Trust, ServerBudgets>> = {
	community: COMMUNITY_BUDGETS,
	/** Community volumes, with the flows community servers may not use opened for testing. */
	dev: {
		...COMMUNITY_BUDGETS,
		creditsSpentCents: 200_000,
		gemsSpent: 2000,
		itemsDestroyed: 200,
		p2pTransfersCents: 200_000,
		storeSpentCents: 200_000,
		tokensOut: 1000,
	},
	official: {
		battlepassXpOut: 500_000,
		// $60,000 an hour ($480,000 a rolling day), sized to fit `levelUps`
		// (#1945): in the busiest real hours a level paid $28 to $31, so 2,000
		// levels are about $60,000. The old $20,000 was full after about 700
		// levels: HK MvM x1000 reached it in normal play on 24 Dec 2026 ($19,999
		// in the hour of 16:00 UTC), and players' goals waited for the next hour.
		creditsOutCents: 6_000_000,
		// Fees and casino stakes; store orders have `storeSpentCents`.
		creditsSpentCents: 250_000_000,
		gemsOut: 20_000,
		// Store items priced in gems (#233). Staff hear of unusual spending at
		// a tenth of it (`BUDGET_UNUSUAL`).
		gemsSpent: 500_000,
		itemsDestroyed: 5000,
		// Sized to fit `levelUps` (#2978): in the busiest real hours a level paid
		// 1.0 to 1.15 items, so 2,000 levels are about 2,300. At 2,000, HK MvM
		// x1000 held rewards back in normal play on 24 and 25 Dec 2026.
		itemsOut: 3000,
		levelUps: 2000,
		luckycoinsOut: 20_000,
		newUsers: 60,
		// $50,000 an hour ($400,000 a rolling day), sized from real traffic
		// (#1134): about 10 times the busiest real hour and 5 times one
		// player's daily casino loss cap (P2P_DAILY_LOSS_CENTS, $10,000).
		// Busiest hour on any server, 13 to 20 Dec 2026: the Gathering night,
		// 20 Dec 12:00 UTC on HK x1000, $4,740.25 applied and $5,480.50 asked
		// for (the old $5,000 cap refused one $740.25 bounty claim ten times);
		// at 14:00 it also refused one $6,767 bounty, which no hour could ever
		// fit. Abuse stays bound per player and pair (P2P_DAILY_LOSS_CENTS,
		// P2P_PAIR_DUELS_PER_DAY), not by this cap. Every official server
		// shares this default; the admin `budgets` override sets one server's.
		p2pTransfersCents: 5_000_000,
		// $28,000,000 an hour. Built from the dearest order a player can place,
		// so an order of 1, 5 or 10 of any item fits, in a busy hour too
		// (#1902: ten Armageddons were refused). Staff hear of unusual spending
		// much earlier (`BUDGET_UNUSUAL`).
		storeSpentCents:
			STORE_BUSY_HOUR_CENTS + STORE_DEAREST_ORDERS * DEAREST_ORDER_CENTS,
		tokensOut: 10_000,
		xpOut: 50_000_000,
	},
};

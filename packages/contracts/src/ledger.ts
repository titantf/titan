// Wallet history (GET /api/commerce/ledger, /ledger/chart, /wallets, /profit): a
// ledger `reason` as a group and a sentence, and the response shapes. Zod-free.
import { COIN_GAME_LEDGER_REASONS } from "./coin-game-ledger";
import { COLOURED_GEM_LEDGER_REASONS } from "./coloured-gem-ledger";
import { COLOURED_GEM_CURRENCIES } from "./coloured-gem-rules";
import { FARM_LEDGER_REASONS } from "./farm-ledger";
import { HIRE_LEDGER_REASONS } from "./hire-ledger";
import { MARKET_LEDGER_REASONS } from "./market-ledger";
import { SITE_REWARD_LEDGER_REASONS } from "./site-reward-ledger";
import { TICKET_LEDGER_REASONS } from "./ticket-ledger";

/**
 * The wallets players see. Reward tickets are earned only and spent on Titan+
 * only (#1827): no picker of a shop, trade, gift or game lists them. Daily
 * tokens are retired (#1000): `profile.tokens` and their old ledger rows stay
 * in the database, but no page, list or picker shows them.
 */
export const WALLET_CURRENCIES = [
	"credits",
	"gems",
	"luckycoins",
	"tickets",
] as const;
export type WalletCurrency = (typeof WALLET_CURRENCIES)[number];

/** What `ledger_entries` holds and pages show: the wallets and coloured gems (#184). */
export const LEDGER_WALLETS = [
	...WALLET_CURRENCIES,
	...COLOURED_GEM_CURRENCIES,
] as const;

/** What the ledger lists: those plus XP (`xp_entries`; old XP has no rows). */
export const LEDGER_CURRENCIES = [...LEDGER_WALLETS, "xp"] as const;
export type LedgerCurrency = (typeof LEDGER_CURRENCIES)[number];

export const LEDGER_GROUPS = [
	"market",
	"trades",
	"shop",
	"casino",
	"rewards",
	"exchange",
	"gifts",
	"staff",
	"other",
] as const;
export type LedgerGroup = (typeof LEDGER_GROUPS)[number];

export const LEDGER_GROUP_LABELS: Record<LedgerGroup, string> = {
	casino: "Casino",
	exchange: "Exchange",
	gifts: "Gifts",
	market: "Market",
	other: "Other",
	rewards: "Rewards",
	shop: "Shop",
	staff: "Staff",
	trades: "Trades",
};

export interface LedgerReasonRule {
	group: LedgerGroup;
	/** Sentence when the entry takes from the balance (default: `text`). */
	out?: string;
	/**
	 * The entry gives back an earlier payment (a buy order that was cancelled):
	 * the profit panel takes it off the purchases instead of calling it a sale.
	 */
	refund?: boolean;
	/** Sentence when the entry adds to the balance. */
	text: string;
	/** Counts toward the trading line of the profit panel. */
	trading?: boolean;
}

/**
 * Every ledger reason the server writes, by exact name. A missing one still
 * shows (see `LEDGER_FALLBACK`), and apps/server's `ledger-reasons.test.ts` lists it.
 */
export const LEDGER_REASONS: Record<string, LedgerReasonRule> = {
	...COIN_GAME_LEDGER_REASONS,
	...COLOURED_GEM_LEDGER_REASONS,
	...FARM_LEDGER_REASONS,
	...HIRE_LEDGER_REASONS,
	...MARKET_LEDGER_REASONS,
	...SITE_REWARD_LEDGER_REASONS,
	...TICKET_LEDGER_REASONS,
	admin: { group: "staff", text: "Balance adjusted by staff" },
	"advent.door": { group: "rewards", text: "Advent Calendar door" },
	"advent.keepsake": {
		group: "rewards",
		text: "Advent Calendar streak keepsake",
	},
	"casino.lottery.reset": {
		group: "casino",
		text: "Weekly lucky coin reset",
	},
	"casino.lottery.tickets": { group: "casino", text: "Lottery ticket" },
	"casino.safe.attempt": { group: "casino", text: "Break the Safe attempt" },
	"casino.safe.bonus": { group: "casino", text: "Break the Safe bonus" },
	"casino.safe.unlocked": { group: "casino", text: "Cracked the safe" },
	"challenges.unlock": { group: "shop", text: "Unlocked a campaign contract" },
	"chemistry.purchase": { group: "shop", text: "Bought a Chemistry Set" },
	"community.reward": { group: "rewards", text: "Community contract reward" },
	"coupon.redeem": { group: "rewards", text: "Redeemed a promo code" },
	"creator.code": { group: "rewards", text: "Sales with your creator code" },
	"daily-games.play": { group: "rewards", text: "Daily Games play" },
	"daily-games.week": { group: "rewards", text: "Daily Games week card" },
	"discord.activity": { group: "rewards", text: "Active on Discord" },
	"event.create": { group: "shop", text: "Created an event" },
	"event.refund": {
		group: "shop",
		refund: true,
		text: "Gems back for a rejected event",
	},
	"exchange.bot-credits": {
		group: "exchange",
		text: "Credits for your trade with the bot",
	},
	"exchange.bot-gems": {
		group: "exchange",
		text: "Gems for your trade with the bot",
	},
	"exchange.bot-reversed": {
		group: "exchange",
		text: "Taken back: Steam reversed your trade with the bot",
	},
	"exchange.bot-reversed-owed": {
		group: "exchange",
		text: "Still owed after Steam reversed your trade with the bot",
	},
	"exchange.buy": { group: "exchange", text: "Gems for your metal order" },
	"exchange.buy-credits": {
		group: "exchange",
		text: "Credits for your metal order",
	},
	"exchange.cancel": {
		group: "exchange",
		text: "Gems back from a cancelled withdrawal",
	},
	"exchange.card-gems": { group: "exchange", text: "Gems you bought by card" },
	"exchange.card-refunded": {
		group: "exchange",
		text: "Taken back: your card payment for gems was refunded",
	},
	"exchange.card-refunded-owed": {
		group: "exchange",
		text: "Still owed after your card payment for gems was refunded",
	},
	"exchange.owed-paid": { group: "exchange", text: "Paid what you owed" },
	"exchange.owed-settled": {
		group: "exchange",
		text: "Staff cleared what you still owed",
	},
	"exchange.refund": { group: "exchange", text: "Exchange order refunded" },
	"exchange.sell": {
		group: "exchange",
		out: "Converted gems to credits",
		text: "Credits from converting gems",
	},
	"exchange.staff-gems": { group: "exchange", text: "Gems added by staff" },
	"exchange.withdraw": {
		group: "exchange",
		text: "Withdrew gems",
	},
	"fishing.sell": {
		group: "rewards",
		text: "Sold a catch from The Old Pond",
	},
	"fortune.map_reward": { group: "rewards", text: "Arcade map reward" },
	"game:battlepass.levelUp": { group: "rewards", text: "Battle pass level" },
	"game:bossDefeated": { group: "rewards", text: "Boss defeated" },
	"game:breakthrough": { group: "rewards", text: "Breakthrough" },
	"game:challenges.completed": {
		group: "rewards",
		text: "Campaign goal completed",
	},
	"game:challenges.quick.win": {
		group: "rewards",
		text: "Quick challenge won",
	},
	"game:challenges.winRun": { group: "rewards", text: "Win run reward" },
	"game:contracts.abandon": {
		group: "rewards",
		text: "Contract abandoned",
	},
	"game:contracts.overdue": { group: "rewards", text: "Contract overdue" },
	"game:contracts.turnIn": { group: "rewards", text: "Contract turned in" },
	"game:items.sell": {
		group: "shop",
		text: "Sold an item back to the shop in game",
	},
	"game:legends.loot": { group: "rewards", text: "Legend robot loot" },
	"game:levelUp": { group: "rewards", text: "Level up reward" },
	"game:minigames.target.win": {
		group: "casino",
		text: "Target minigame win",
	},
	"game:missions.complete": {
		group: "rewards",
		text: "Team Contract completed",
	},
	"game:mvmChallenge": { group: "rewards", text: "MvM challenge completed" },
	"game:mvmRating": { group: "rewards", text: "MvM mission rating bonus" },
	"game:mvmRecord": { group: "rewards", text: "MvM record bonus" },
	"game:playtime": { group: "rewards", text: "Play time reward" },
	"game:quests.completed": {
		group: "rewards",
		text: "Daily contract completed",
	},
	"game:roundWon": { group: "rewards", text: "Round won" },
	"game:sidequests.complete": {
		group: "rewards",
		text: "Team Contract completed",
	},
	"game:store.purchase": {
		group: "shop",
		text: "Bought from the in-game store",
	},
	"game:store.showdown": { group: "rewards", text: "Won a Showdown" },
	"game:store.use.expPack": { group: "rewards", text: "Used an EXP pack" },
	"game:streak.day": { group: "rewards", text: "Battle streak day" },
	"game:teamcontracts.complete": {
		group: "rewards",
		text: "Team Contract completed",
	},
	"game:xp": { group: "rewards", text: "Earned while playing" },
	"giftcard.refund-clawback": {
		group: "shop",
		text: "Gift card payment refunded",
	},
	// Never written: the server adds it to a player's ledger (one per currency)
	// for the balance held before the first row, see LEDGER_OPENING_REASON.
	"history.opening": { group: "other", text: "Before history started" },
	"hunt.win": { group: "rewards", text: "Won The Hunt" },
	"inventory.art": { group: "rewards", text: "Finished an artwork" },
	"inventory.collection": {
		group: "rewards",
		text: "Put an item in the collection book",
	},
	"inventory.enchant": { group: "shop", text: "Tried to enchant an item" },
	"inventory.exppack.correction": {
		group: "rewards",
		text: "Took back XP an EXP pack gave above its label",
	},
	"inventory.pet-breeding": {
		group: "shop",
		text: "Paid for breeding two pets",
	},
	"inventory.pet-expedition": { group: "rewards", text: "Found by your pets" },
	"inventory.pet-stadium": { group: "rewards", text: "Earned in pet stadiums" },
	"inventory.sell": { group: "shop", text: "Sold an item back to the shop" },
	"inventory.trade-up": { group: "shop", text: "Paid for a trade-up" },
	"inventory.use.exppack": { group: "rewards", text: "Used an EXP pack" },
	"inventory.use.giftcard": { group: "gifts", text: "Used a gift card" },
	"inventory.use.redpacket": {
		group: "gifts",
		text: "Opened a Lunar New Year red packet",
	},
	"inventory.use.refund": { group: "shop", text: "Used a refund voucher" },
	"legends.loot": { group: "rewards", text: "Legend loot" },
	"legends.tier": { group: "rewards", text: "Legend contributor tier" },
	"levelup.payback": {
		group: "rewards",
		text: "Level up reward you missed",
	},
	"mine.smelt": {
		group: "rewards",
		text: "Smelted ore in the Australium Mine",
	},
	"mvm.contract.payback": {
		group: "rewards",
		text: "Team Contract completed, paid late",
	},
	"mvm.episode.payback": {
		group: "rewards",
		text: "Machine Attacks episode bonus, paid late",
	},
	"promotion.gems": { group: "rewards", text: "Promotion reward" },
	"referral.referred": {
		group: "rewards",
		text: "Welcome reward for joining through a referral",
	},
	"referral.referrer": { group: "rewards", text: "Referral reward" },
	"season.reward": { group: "rewards", text: "Season reward" },
	"seed.demo": { group: "staff", text: "Demo starting balance" },
	"shop.bundle": { group: "shop", text: "Bought a shop bundle" },
	"shop.cart": { group: "shop", text: "Cart checkout" },
	"shop.cart.gift": { group: "gifts", text: "Gifted a cart" },
	"shop.cheatcode": { group: "shop", text: "Bought a cheat code" },
	"shop.exppack": { group: "shop", text: "Bought an EXP pack" },
	"shop.gift.giftcard": { group: "gifts", text: "Sent a gift card" },
	"shop.gift.plus": { group: "gifts", text: "Sent a Titan+ pass" },
	"shop.purchase": { group: "shop", text: "Bought from the shop" },
	// The player ended the run.
	"site:challenges.winRun": { group: "rewards", text: "Win run reward" },
	// Given later by the website: a run that counts again, the places of a week.
	"site:mvmRating": { group: "rewards", text: "MvM mission rating bonus" },
	"site:mvmRecord": { group: "rewards", text: "MvM record bonus" },
	"social.award": { group: "shop", text: "Gave an award" },
	"social.highlight": { group: "shop", text: "Highlighted a post" },
	"social.temperature_of_love": {
		group: "rewards",
		text: "Likes on your posts",
	},
	"supply.cancel": { group: "shop", text: "Supply store order refunded" },
	"supply.order": { group: "shop", text: "Supply store order" },
	"supply.refund": {
		group: "shop",
		refund: true,
		text: "Supply store order refunded by staff",
	},
	"trade.give": {
		group: "trades",
		text: "Paid in a trade",
		trading: true,
	},
	"trade.receive": {
		group: "trades",
		text: "Received in a trade",
		trading: true,
	},
	"trade.tax": { group: "trades", text: "Tax on a trade", trading: true },
	"vote.payout": { group: "rewards", text: "Workshop vote payout" },
	"vote.quiz": { group: "rewards", text: "Correct answer in a quiz vote" },
	"wardrobe.price-back": {
		group: "shop",
		refund: true,
		text: "Credits back: moving poses cost less now",
	},
	"welcome.start": { group: "rewards", text: "Welcome credits" },
};

/**
 * Reason families whose last part varies (a daily task, a loot kind, a game
 * event type). The first matching prefix wins: longer prefixes come first.
 */
export const LEDGER_REASON_PREFIXES: readonly (readonly [
	string,
	LedgerReasonRule,
])[] = [
	["progression.daily.", { group: "rewards", text: "Daily reward" }],
	// Per-play arcade rewards (#989): the website's games, and the farm in game.
	["site:arcade.", { group: "rewards", text: "Arcade play" }],
	["game:arcade.", { group: "rewards", text: "Arcade play in game" }],
	["game:casino.", { group: "casino", text: "In-game casino" }],
	["game:weekly-", { group: "rewards", text: "Weekly play time reward" }],
	["game:loot:", { group: "rewards", text: "Loot picked up in game" }],
	["supply.", { group: "shop", text: "Supply store order" }],
	["market.", { group: "market", text: "Market activity", trading: true }],
	["game:", { group: "rewards", text: "Earned in game" }],
];

/** An unknown reason: shown, neutral, and counted under "Other". */
export const LEDGER_FALLBACK: LedgerReasonRule = {
	group: "other",
	text: "Balance change",
};

export function ledgerRule(
	reason: string
): LedgerReasonRule & { known: boolean } {
	const exact = LEDGER_REASONS[reason];
	if (exact) {
		return { ...exact, known: true };
	}
	for (const [prefix, rule] of LEDGER_REASON_PREFIXES) {
		if (reason.startsWith(prefix)) {
			return { ...rule, known: true };
		}
	}
	return { ...LEDGER_FALLBACK, known: false };
}

export const ledgerGroupOf = (reason: string): LedgerGroup =>
	ledgerRule(reason).group;

/** The table's sentence for a reason and the sign of its delta. */
export function ledgerSentence(reason: string, delta: number): string {
	const rule = ledgerRule(reason);
	return delta < 0 ? (rule.out ?? rule.text) : rule.text;
}

/* -------------------------------- responses ------------------------------- */

/** One row of GET /api/commerce/ledger. Amounts: credits in cents, others whole. */
export interface LedgerItem {
	balanceAfter: number;
	createdAt: string;
	currency: LedgerCurrency;
	delta: number;
	group: LedgerGroup;
	/**
	 * Site path of what the entry came from (the order, trade, item, server…),
	 * or null when no page shows it to this viewer.
	 */
	href: string | null;
	id: string;
	/**
	 * Whose row it is: only on the whole economy's ledger
	 * (/api/admin/economy/ledger), where rows of every player mix.
	 */
	player?: LedgerPlayer;
	/** Machine reason (kept for support: a ticket can quote it). */
	reason: string;
	/** Plain sentence, e.g. "Sold Skull Charm on the market". */
	text: string;
}

/** The player a row of the whole economy's ledger belongs to. */
export interface LedgerPlayer {
	avatar: string;
	/** `Profile.country` ("" when unknown). */
	country: string;
	id: string;
	name: string;
}

/**
 * The reason of the one row per currency that stands for everything before
 * the ledger began: its amount is the balance just before the first row (or
 * the whole balance when there is none). It has no source and no link.
 */
export const LEDGER_OPENING_REASON = "history.opening";

/** One day of GET /api/commerce/ledger/chart, in its `timezone` (else UTC). */
export interface LedgerChartDay {
	/** Balance at the end of the day. */
	balance: number;
	/** "YYYY-MM-DD" (UTC). */
	date: string;
	/** Sum of what came in that day. */
	in: number;
	/** Sum of what went out that day, as a positive number. */
	out: number;
}

/** GET /api/commerce/ledger/chart: one currency's balance and daily change. */
export interface LedgerChart {
	currency: LedgerCurrency;
	/** Every day of the range, oldest first. */
	days: LedgerChartDay[];
}

export const PROFIT_RANGES = ["7d", "30d", "all"] as const;
export type ProfitRange = (typeof PROFIT_RANGES)[number];

export interface ProfitGroupLine {
	group: LedgerGroup;
	/** Sum of the positive deltas. */
	in: number;
	net: number;
	/** Sum of the negative deltas, as a positive number. */
	out: number;
}

export interface ProfitCurrency {
	currency: WalletCurrency;
	groups: ProfitGroupLine[];
	in: number;
	net: number;
	out: number;
	/** Net of the same length of time right before the range; null for "all". */
	previousNet: number | null;
	/** Market and trade currency only (item values are not counted). */
	trading: {
		marketPurchases: number;
		marketSales: number;
		net: number;
		tradesPaid: number;
		tradesReceived: number;
	};
}

/** GET /api/commerce/profit. */
export interface ProfitReport {
	currencies: ProfitCurrency[];
	/** Number of ledger entries in the range (0 = no activity). */
	entries: number;
	from: string | null;
	range: ProfitRange;
	to: string;
}

export interface WalletView {
	balance: number;
	/** Net change over the last 24 hours. */
	change24h: number;
	currency: WalletCurrency;
	/** Closing balance per UTC day, oldest first, today last. */
	series: number[];
}

/** GET /api/commerce/wallets. */
export interface WalletsOverview {
	/** UTC days in every `series`. */
	days: number;
	wallets: WalletView[];
}

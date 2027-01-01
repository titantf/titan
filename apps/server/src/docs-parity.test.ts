// The player docs (apps/fumadocs/content/docs) state rules the server
// enforces. This suite keeps them in step: the limits and timings the pages
// quote are compared with the constants. Boosts and currency rates are in
// docs-parity-boosts.test.ts. The provably-fair verifier snippets
// are executed against the server in docs-parity-fair.test.ts.
// Pure: no database.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { LOTTERY_BATCH_MAX } from "@hype/contracts/casino";
import { COIN_STAKE_MAX } from "@hype/contracts/coinflip";
import { MAX_STORE_FAVOURITES } from "@hype/contracts/commerce";
import {
	COMMUNITY_REWARD_TIERS,
	communityPlacesText,
	communityRewardText,
} from "@hype/contracts/community-rewards";
import {
	FLAIR,
	FLAIR_KIND_LABEL,
	FLAIR_SHOP_CENTS,
	flairSourceShort,
	formatFlairCredits,
	isEarnedFlairSource,
	SEASON_FLAIR,
	THEME_FLAIR,
} from "@hype/contracts/flair-catalog";
import { themeBundleCents } from "@hype/contracts/flair-source";
import {
	GUILD_DESCRIPTION_MAX,
	GUILD_MAX_OPEN_REQUESTS,
	GUILD_NAME_MAX,
	GUILD_NAME_MIN,
	GUILD_PENDING_DAYS,
	GUILD_TAG_MAX,
	GUILD_TAG_MIN,
} from "@hype/contracts/guilds-limits";
import {
	GUILD_BASE_SEATS,
	GUILD_XP_DAILY_CAP,
	GUILD_XP_PER,
} from "@hype/contracts/guilds-rules";
import { ITEM_LEVEL_MAX, ITEM_LEVEL_MIN } from "@hype/contracts/item-schema";
import {
	MYSTERYBOX_MAX_ITEMS,
	MYSTERYBOX_MESSAGE_MAX,
	MYSTERYBOX_NAME_MAX,
	TRADE_MAX_ITEMS_PER_SIDE,
	TRADE_MESSAGE_MAX,
} from "@hype/contracts/market";
import { RHYTHM_GRACE_MS } from "@hype/contracts/rhythm-rules";
import {
	placeText,
	SEASON_REWARD_TIERS,
	seasonRewardText,
} from "@hype/contracts/season-rewards";
import { LOTTERY_RULES, MAX_ACTIVE_CHALLENGES } from "@hype/db";
import {
	CASINO_COINS_MAX,
	CASINO_ESCROW_TIMEOUT_SECONDS,
	CASINO_LIMITS,
	CHEAT_CODES,
	CHEAT_PERSONAL_CAP_SECONDS,
	CHEAT_SHARED_COOLDOWN_SECONDS,
	DUEL_EXPIRE_SECONDS,
	JACKPOT_COUNTDOWN_SECONDS,
	JACKPOT_MAX_ENTRANTS,
	STORE_USE_COOLDOWN_SECONDS,
	TOWERS_LUCKY_COINS,
	TOWERS_PAY,
	TOWERS_RULES,
} from "@hype/game-contract";
import {
	SEASON_LEVEL_BASE_XP,
	SEASON_LEVEL_MILESTONES,
	SEASON_LEVEL_STEP_XP,
	xpForLevel,
	xpToNextLevel,
} from "@hype/game-contract/season";

import { BODY_LIMITS, DEFAULT_BODY_LIMIT } from "./app";
import { commandSchema, lines } from "./routes/servers/admin/shared";
import { nextSunday } from "./services/casino/common";
import { COINFLIP_EXPIRY_MS } from "./services/coinflip/coinflips";
import { JACKPOT_LONE_REFUND_MS } from "./services/coinflip/jackpot";
import {
	P2P_DAILY_LOSS_CENTS,
	P2P_DAILY_LOSS_COINS,
	P2P_PAIR_DUELS_PER_DAY,
} from "./services/game/casino/common";
import { SELL_RATE, sellPrice } from "./services/inventory/catalog";
import { seasonWindow } from "./services/progression/seasons/clock";
import {
	FREEZE_GRACE_MS,
	LEVEL_BADGES,
	PLACEMENT_BADGES,
} from "./services/progression/seasons/freeze";
import {
	publicConfig,
	tradebotConfigFromEnv,
} from "./services/tradebot/config";
import { doc, usd } from "./testing/docs";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

describe("casino docs quote the server's limits", () => {
	test("hold the beat: the wait for a result", () => {
		expect(doc("casino/hold-the-beat.mdx")).toContain(
			`waits **${RHYTHM_GRACE_MS / 1000} seconds** for your result`
		);
	});

	test("coinflips: stake limits, auto-cancel after 7 days", () => {
		const page = doc("casino/coinflips.mdx");
		expect(page).toContain(
			`**1 to ${COIN_STAKE_MAX.toLocaleString("en-US")}**`
		);
		expect(COINFLIP_EXPIRY_MS).toBe(7 * DAY);
		expect(page).toContain("within **7 days** is cancelled");
		expect(page).toContain("Cancel & return coins");
	});

	test("jackpot: stake limits, lone-player refund after 24 hours", () => {
		const page = doc("casino/jackpot.mdx");
		expect(page).toContain(
			`**1 to ${COIN_STAKE_MAX.toLocaleString("en-US")} Lucky Coins**`
		);
		expect(JACKPOT_LONE_REFUND_MS).toBe(24 * HOUR);
		expect(page).toContain("**Nobody else joins within 24 hours**");
	});

	test("lottery: per-purchase cap and the Sunday 00:00 UTC draw", () => {
		const page = doc("casino/lottery.mdx");
		expect(page).toContain(
			`**${LOTTERY_BATCH_MAX.toLocaleString("en-US")} tickets** with random numbers`
		);
		expect(page).toContain(
			`**${LOTTERY_RULES.maxBatch.toLocaleString("en-US")} tickets** in a row`
		);
		// Titan runs on UTC: the draw is Sunday 00:00 UTC (the old site drew at
		// Sunday 00:00 in Singapore, which was Saturday 16:00 UTC).
		const draw = nextSunday(new Date("2026-10-21T12:00:00Z"));
		expect(draw.toISOString()).toBe("2026-10-25T00:00:00.000Z");
		expect(page).toContain("Sunday at 00:00 UTC**");
		expect(page).not.toContain("UTC+8");
		expect(page).not.toContain("Singapore");
	});
});

describe("community docs quote the server's rules", () => {
	test("guilds: seats, name and tag rules, requests, lapse time", () => {
		const page = doc("community/guilds.mdx");
		expect(page).toContain(`**${GUILD_BASE_SEATS} members**`);
		expect(page).toContain(
			`**${GUILD_NAME_MIN} to ${GUILD_NAME_MAX}** characters`
		);
		expect(page).toContain(`**${GUILD_TAG_MIN} to ${GUILD_TAG_MAX}** letters`);
		expect(page).toContain(`Up to **${GUILD_DESCRIPTION_MAX}** characters`);
		expect(page).toContain(
			`up to **${GUILD_MAX_OPEN_REQUESTS}** open requests`
		);
		expect(page).toContain(`after **${GUILD_PENDING_DAYS} days**`);
		expect(page).toContain(`up to **${GUILD_XP_DAILY_CAP}** guild XP a day`);
		expect(page).toContain(
			`| Turn in a contract, also a guild contract | **${GUILD_XP_PER.contract}** |`
		);
		expect(page).toContain(
			`| Win a Team Contract | **${GUILD_XP_PER.team}** |`
		);
	});
});

describe("economy docs quote the server's rules", () => {
	test("sell-back: 60% of min(current price, price paid), with the documented example", () => {
		expect(SELL_RATE).toBe(0.6);
		const item = { function: "trail", price: 1000 };
		// Bought for $5.00 in a 50% sale, sold after it ended.
		expect(sellPrice({ ...item, sale: 0 }, 500)).toBe(300);
		// Bought for $10.00, sold during the 50% sale.
		expect(sellPrice({ ...item, sale: 0.5 }, 1000)).toBe(300);
		// Not bought in the shop: the current price alone.
		expect(sellPrice({ ...item, sale: 0 })).toBe(600);
		const shop = doc("economy/shop.mdx");
		expect(shop).toContain("60% of the lower of its\ncurrent shop price");
		expect(shop).toContain("60% × $5.00 = **$3.00**");
		expect(doc("economy/inventory.mdx")).toContain(
			"**60%** of the lower of the item's current shop price"
		);
	});

	test("market and trading limits", () => {
		const market = doc("economy/market.mdx");
		expect(market).toContain(
			`| Items per bundle | **1 to ${MYSTERYBOX_MAX_ITEMS}** |`
		);
		expect(market).toContain(
			`| Bundle name | Up to **${MYSTERYBOX_NAME_MAX}** characters |`
		);
		expect(market).toContain(
			`| Message | Up to **${MYSTERYBOX_MESSAGE_MAX}** characters`
		);
		expect(market).not.toContain("You cannot list this item for more than");
		const trading = doc("economy/trading.mdx");
		expect(trading).toContain(
			`Up to **${TRADE_MAX_ITEMS_PER_SIDE}** of yours and up to **${TRADE_MAX_ITEMS_PER_SIDE}** of theirs`
		);
		expect(trading).toContain(
			`up to **${TRADE_MESSAGE_MAX.toLocaleString("en-US")}** characters`
		);
	});

	test("cheat codes: every code, its kind and length, the cap, the shared pause", () => {
		const page = doc("economy/cheat-codes.mdx");
		for (const c of CHEAT_CODES) {
			const kind = c.kind === "shared" ? "Shared" : "Personal";
			expect(page).toContain(
				`| ${c.name} | ${kind} | **${c.seconds / 60} minutes** | ${c.description}`
			);
		}
		expect(page).toContain(
			`**${CHEAT_PERSONAL_CAP_SECONDS / 60} minutes** from now`
		);
		expect(page).toContain(
			`refuses another one for **${CHEAT_SHARED_COOLDOWN_SECONDS / 60} minutes**`
		);
		expect(page).toContain(
			`**${STORE_USE_COOLDOWN_SECONDS} seconds** after your last item use`
		);
	});

	test("Titan+ key plans match the trade bot's default pricing", () => {
		const schema = readFileSync(
			join(import.meta.dir, "../.env.schema"),
			"utf8"
		);
		const defaultOf = (key: string) => {
			const value = new RegExp(`^${key}=(\\d+)$`, "mu").exec(schema)?.[1];
			expect(value, `${key} default in .env.schema`).toBeDefined();
			return Number(value);
		};
		const config = publicConfig(
			tradebotConfigFromEnv({
				TITAN_PLUS_KEYS_PER_MONTH: defaultOf("TITAN_PLUS_KEYS_PER_MONTH"),
				TITAN_PLUS_KEYS_PER_YEAR: defaultOf("TITAN_PLUS_KEYS_PER_YEAR"),
				TRADEBOT_MAX_MONTHS: defaultOf("TRADEBOT_MAX_MONTHS"),
				TRADEBOT_ORDER_TTL_MINUTES: defaultOf("TRADEBOT_ORDER_TTL_MINUTES"),
			})
		);
		const page = doc("economy/titan-plus.mdx");
		for (const { keys, months } of config.plans) {
			const label = `${months} month${months === 1 ? "" : "s"}`;
			expect(page).toContain(
				`| ${label} | **${keys} key${keys === 1 ? "" : "s"}**`
			);
		}
		expect(config.maxMonths).toBe(12);
		expect(page).toContain("any number of months from 1 to 12");
		expect(config.orderTtlMinutes).toBe(30);
		expect(page).toContain(`within ${config.orderTtlMinutes} minutes`);
		expect(page).toContain(`expires ${config.orderTtlMinutes} minutes**`);
	});
});

describe("progression docs quote the server's limits", () => {
	test("60 active campaign goals", () => {
		expect(MAX_ACTIVE_CHALLENGES).toBe(60);
		expect(doc("progression/challenges.mdx")).toContain(
			`at most **${MAX_ACTIVE_CHALLENGES} goals**`
		);
	});

	test("community goal: the rewards by place are the ones the server pays", () => {
		const page = doc("progression/challenges.mdx");
		for (const t of COMMUNITY_REWARD_TIERS) {
			expect(page).toContain(
				`| ${communityPlacesText(t)} | ${communityRewardText(t)} |`
			);
		}
	});

	test("seasons: monthly, the level curve table, the freeze delay and the badges", () => {
		const page = doc("progression/seasons.mdx");
		const n = (v: number) => v.toLocaleString("en-US");
		// One UTC calendar month per season.
		const first = new Date("2026-11-01T00:00:00Z");
		expect(seasonWindow(first, 1).endsAt.toISOString()).toBe(
			"2026-12-01T00:00:00.000Z"
		);
		expect(page).toContain("A season lasts **one calendar month**");
		expect(page).toContain(
			`**${n(SEASON_LEVEL_BASE_XP)} + ${SEASON_LEVEL_STEP_XP} x (n - 1) XP**`
		);
		// The first levels and the step into every badge milestone.
		for (const from of [
			1,
			2,
			3,
			...SEASON_LEVEL_MILESTONES.map((m) => m - 1),
		]) {
			expect(page).toContain(
				`| ${from} | ${from + 1} | ${n(xpToNextLevel(from))} | ${n(xpForLevel(from + 1))} |`
			);
		}
		expect(FREEZE_GRACE_MS).toBe(10 * 60_000);
		expect(page).toContain("About ten minutes after a season ends");
		expect(PLACEMENT_BADGES.map((b) => b.top)).toEqual([1, 10, 100]);
		// Monthly milestones (designer, accepted 29 Nov 2026): 5, 15, 30, 50.
		expect(LEVEL_BADGES.map((b) => b.level).sort((a, b) => a - b)).toEqual([
			5, 15, 30, 50,
		]);
		expect(page).toContain("| Season N level 5, 15, 30 or 50 |");
	});

	test("seasons: the top 100 reward table is the one the server pays", () => {
		const page = doc("progression/seasons.mdx");
		for (const t of SEASON_REWARD_TIERS) {
			const places =
				t.from === t.to
					? placeText(t.from)
					: `${placeText(t.from)} to ${placeText(t.to)}`;
			expect(page).toContain(
				`| ${places} | ${t.name} | ${seasonRewardText(t)} |`
			);
		}
		expect(page).toContain(
			"**34,000 gems, $12,000 in credits, 2,250,000 XP and 131 chests** per"
		);
		// Accounts left out by staff (seasons/excluded.ts): the next player moves up.
		expect(page).toContain("**Staff automation accounts**");
		expect(page).toContain("the **next player moves up**");
	});
});

describe("in-game casino docs quote the contract", () => {
	const page = doc("casino/in-game.mdx");

	const coins = (n: number) => n.toLocaleString("en-US");
	const upTo = (min: number) => `**${min} to ${coins(CASINO_COINS_MAX)}**`;

	test("stakes", () => {
		expect(page).toContain(
			`| Jackpot | \`!jackpot <coins>\` | ${upTo(1)} lucky coins |`
		);
		expect(page).toContain(`${upTo(0)} lucky coins | A coin flip`);
		expect(page).toContain(`${upTo(0)} lucky coins | Both players pick`);
		expect(page).toContain(
			`| Towers | \`!towers\` | **${TOWERS_LUCKY_COINS} lucky coins** per attempt |`
		);
		const { max, min } = CASINO_LIMITS.bounty;
		expect(page).toContain(
			`**${usd(min)} to ${usd(max)}** of credits | Whoever kills`
		);
	});

	test("jackpot, duels, limits and refunds", () => {
		expect(page).toContain(`up to **${JACKPOT_MAX_ENTRANTS} players**`);
		expect(page).toContain(`**${JACKPOT_COUNTDOWN_SECONDS}-second** countdown`);
		expect(page).toContain(`**${DUEL_EXPIRE_SECONDS} seconds** to accept`);
		expect(page).toContain(
			`at most **${coins(P2P_DAILY_LOSS_COINS)} lucky coins** in duels and at most **${usd(P2P_DAILY_LOSS_CENTS)}** in bounties per day`
		);
		expect(page).toContain(`at most **${P2P_PAIR_DUELS_PER_DAY} duels** a day`);
		expect(CASINO_ESCROW_TIMEOUT_SECONDS).toBe(2 * 3600);
		expect(page).toContain("two hours after its last action is refunded");
	});

	test("the Towers table", () => {
		const names = { easy: "Easy", hard: "Hard", medium: "Medium" } as const;
		for (const [difficulty, pay] of Object.entries(TOWERS_PAY)) {
			const key = difficulty as keyof typeof names;
			const { bombs, columns } = TOWERS_RULES[key];
			const credits = pay.map((c) => `$${(c / 100).toFixed(2)}`).join(", ");
			expect(page).toContain(
				`| ${names[key]} | ${pay.length} | ${columns} | ${columns - bombs} | ${credits} |`
			);
		}
	});

	test("only website games are called provably fair", () => {
		expect(doc("casino/index.mdx")).toContain(
			"every website game that picks a\nwinner at random is [provably fair]"
		);
		expect(doc("casino/provably-fair.mdx")).toContain(
			"Every random result in the website casino"
		);
	});
});

describe("api docs", () => {
	test("body limits: the default and every raised prefix", () => {
		const page = doc("api/index.mdx");
		expect(DEFAULT_BODY_LIMIT).toBe(256 * 1024);
		expect(page).toContain("**256 KiB** by default");
		for (const [prefix, bytes] of BODY_LIMITS) {
			expect(bytes).toBe(1024 * 1024);
			expect(page).toContain(`\`${prefix}\``);
		}
		expect(page).toContain("Titan Launcher");
	});
});

describe("the /commands seed", () => {
	test("every generated line passes the bulk-import schema", () => {
		const text = readFileSync(
			join(import.meta.dir, "../../../docs/game/server-commands.txt"),
			"utf8"
		);
		const rows = lines(text);
		expect(rows.length).toBeGreaterThan(100);
		for (const line of rows) {
			const [command = "", alias = "", description = "", category = ""] =
				line.split("|");
			const parsed = commandSchema.safeParse({
				alias,
				category,
				command,
				description,
			});
			expect(parsed.success, line).toBe(true);
		}
		expect(text).toContain("!settings [name]|!set, !setting, !titan|");
		// titan-cosmetics answers it itself on an Idle server (#1816).
		expect(text).toContain("!glow|!rainbow|");
	});
});

/** The Christmas season's contracts by their old name, gone with the counters (#1628). */
const FESTIVE = /festive/i;

describe("flair docs quote how every item is got", () => {
	const page = doc("economy/flair.mdx");

	test("every shop quality is listed with its price in credits", () => {
		for (const [quality, cents] of Object.entries(FLAIR_SHOP_CENTS)) {
			expect(page).toContain(`| ${quality} | ${formatFlairCredits(cents)} |`);
		}
	});

	test("every profile theme is listed with its quality and its bundle's price", () => {
		for (const { animated, name, quality } of THEME_FLAIR) {
			expect(page).toContain(
				`| **${name}** | ${quality} | ${animated ? "Yes" : "No"} |`
			);
			expect(page).toContain(
				`| ${quality} | ${formatFlairCredits(themeBundleCents(quality))} |`
			);
		}
	});

	test("every earned item is listed with its goal", () => {
		const earned = FLAIR.filter((i) => isEarnedFlairSource(i.source));
		expect(earned.length).toBeGreaterThan(0);
		for (const item of earned) {
			expect(page).toContain(
				`| **${item.name}** | ${FLAIR_KIND_LABEL[item.kind]} | ${flairSourceShort(item.source)} |`
			);
		}
	});

	test("season items: the reward of the season's campaign contract, listed while it runs", () => {
		// A season item is a campaign's reward (#1628), and
		// @hype/contracts/flair-listing lists one the player does not own only
		// while its season runs. The page names no season item, so it stays true
		// from one season to the next.
		expect(SEASON_FLAIR.length).toBeGreaterThan(0);
		expect(page).toContain("the reward of a season's Campaign contract");
		expect(page).toContain("while its season runs");
		expect(page).not.toContain("Free for everyone while the season runs");
		expect(page).not.toMatch(FESTIVE);
		for (const item of SEASON_FLAIR) {
			expect(page).not.toContain(item.name);
		}
	});

	test("the page no longer prices flair in hours", () => {
		expect(page).not.toContain("priced in **hours of play**");
		expect(page).not.toContain("Buying flair is not open yet");
	});
});

describe("item schema docs", () => {
	test("favourites cap and level bounds", () => {
		const shop = doc("economy/shop.mdx");
		expect(shop).toContain(`up to **${MAX_STORE_FAVOURITES}** items`);
		expect(shop).toContain(`**Level ${ITEM_LEVEL_MIN}-${ITEM_LEVEL_MAX}**`);
	});
});

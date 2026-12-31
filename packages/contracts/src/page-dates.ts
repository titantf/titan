/**
 * The day each page of the menus went live (UTC), by address. Its entry in the
 * menus and tabs shows "New" for 30 days from it, to players who joined before
 * that day, until they open the page (titan#2914).
 *
 * A page that is added to the site's menus needs its date here, or
 * lib/new-badges/dates.test.ts of apps/web fails. Nothing has to be taken out by
 * hand: an old date shows nothing. A page that only moved to another address is not new.
 */
export const PAGE_DATES = {
	"2026-12-17": [
		"/arcade",
		"/arcade/farm",
		"/guilds",
		"/leaderboards/titles",
		"/rebirth",
		"/studio/film",
	],
	"2026-12-20": ["/about", "/leaderboards/playtime", "/leaderboards/richest"],
	"2026-12-21": ["/inventory/medals", "/items", "/studio/missions", "/thanks"],
	"2026-12-22": [
		"/bans",
		"/contracts/community",
		"/contracts/team",
		"/events/seasonal",
	],
	"2026-12-23": [
		"/blog",
		"/contracts/elite",
		"/contracts/guild",
		"/contracts/market",
		"/contracts/side",
		"/hire",
		"/insights",
		"/leaderboards/couples",
		"/missions",
		"/workshop/balance",
	],
	"2026-12-24": [
		"/arcade/bingo",
		"/arcade/blackjack",
		"/arcade/crash",
		"/arcade/fishing",
		"/arcade/poker",
		"/arcade/rhythm",
		"/arcade/roulette",
		"/bank/coloured-gems",
		"/bank/exchange",
		"/black-vs-white",
		"/blueprints",
		"/contests",
		"/helpers",
		"/hunt",
		"/loadout/website",
		"/market/auctions",
		"/market/bundles",
		"/messages",
		"/mileage",
		"/support/topics",
		"/theme",
		"/tournament",
	],
	"2026-12-25": [
		"/arcade/daily",
		"/arcade/sleigh",
		"/leaderboards/career",
		"/servers/boosts",
		"/win-run",
	],
	"2026-12-26": ["/pets/breeding", "/pets/leaderboards"],
	"2026-12-27": ["/pets"],
	"2026-12-28": [
		"/deathrun",
		"/pets/expeditions",
		"/pets/stadiums",
		"/weapons",
	],
	"2026-12-29": ["/pets/mine", "/wishlist"],
	"2026-12-31": ["/arcade/mines", "/arcade/plinko", "/arcade/slide"],
} as const satisfies Record<string, readonly string[]>;

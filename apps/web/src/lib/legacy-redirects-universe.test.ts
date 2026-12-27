/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { LEGACY_REDIRECTS } from "./legacy-redirects";
import { UNIVERSE_REDIRECTS } from "./legacy-redirects-universe";
import { docsPages, sourcePattern } from "./testing/app-routes";

const SPACE = /\s+/;

/** Every page of the old guide's sitemap, as it was when it closed. */
const SITEMAP = `
glossary faq accounts/player-profiles accounts/settings progression/xp
progression/xp/xp-table progression/xp/supercharge-xp
progression/xp/breakthroughs progression/levels
progression/levels/levels-table leaderboards/overview leaderboards/overall
leaderboards/national leaderboards/activity leaderboards/couple
items/content-packs items/currencies items/currencies/untitled
items/currencies/gems items/currencies/lucky-coins items/item-types
items/rarities items/special-items items/special-items/exp-packs
items/special-items/chests items/special-items/chests/weekly-chests
items/special-items/trading-cards items/special-items/supply-drop-fragments
items/special-items/supply-chest-fragments
items/special-items/black-and-white-knight-name-tags
items/special-items/mythic-name-tags items/shop items/shop/gifts-shop
items/shop/gifts-shop/gift-cards items/shop/gifts-shop/titan-plus-gift-pass
items/black-market items/black-market/mystery-boxes items/backpack
items/backpack/selling-items items/loadout items/loadout/random-loadouts
items/supply-crates items/battle-pass items/trading items/bank items/casino
items/casino/web items/casino/web/super-jackpot
items/casino/web/break-the-safe items/casino/web/lottery
items/casino/web/coinflip items/casino/web/provably-fair items/casino/server
items/casino/server/jackpot items/casino/server/towers
items/casino/server/betrayal-rock-paper-scissors items/casino/server/coinflip
items/giveaways items/oddities law/quests law/challenges
law/challenges/community-challenges law/missions law/jobs law/api
law/api/modules law/api/parameters-1 law/api/parameters-1/parameters
law/api/parameters-1/maps law/api/parameters-1/gamemodes-1 chat/chat-colors
champions/seasons champions/bucks champions/bucks/trivia champions/bucks/bread
champions/bucks/vault events/seasonal events/recurring
events/recurring/always-active events/recurring/always-active/quick-challenges
events/recurring/always-active/target-elimination
events/recurring/always-active/last-to-leave events/recurring/yearly
events/recurring/yearly/family-photo events/recurring/monthly
events/recurring/weekly events/recurring/weekly/boosted-drops
events/recurring/weekly/lucky-mondays
events/recurring/weekly/double-xp-fridays
events/recurring/weekly/gem-rush-weekends events/recurring/weekly/lottery
events/recurring/weekly/weekend-multipliers events/recurring/daily
events/recurring/daily/daily-raids events/recurring/daily/twilight-hours
servers/commands servers/chat-prefixes servers/supplies
servers/supplies/supply-drops servers/supplies/supply-chests
servers/supplies/supply-faucets servers/loot servers/loot/xp-drops
servers/loot/gem-drops servers/easter-eggs servers/easter-eggs/skins
servers/easter-eggs/42-messages gamemodes/hub gamemodes/hub/smash-bros
gamemodes/hub/prop-hunt gamemodes/hub/freak-fortress gamemodes/hub/instagib
gamemodes/hub/deathrun gamemodes/archived gamemodes/archived/2fort
gamemodes/archived/battle-royale gamemodes/archived/hightower
gamemodes/archived/trade gamemodes/archived/tf2-ware
gamemodes/archived/turbine gamemodes/archived/vsh
gamemodes/archived/zombie-mod gamemodes/archived/zombie-survival gamemodes/x10
gamemodes/x100 gamemodes/x1000 gamemodes/bowling gamemodes/dodgeball
gamemodes/machine-attacks gamemodes/mann-vs-machine gamemodes/orange
gamemodes/slender-fortress gamemodes/uber-upgrades website/emotes
website/activity-posts website/forums website/daily-tasks website/referrals
website/sponsorships website/promotions website/easter-eggs
website/easter-eggs/loading-messages history/timeline history/evolution
history/evolution/titan-i history/evolution/titan-ii
history/evolution/titan-iii history/evolution/titan-iv
history/evolution/titan-2 history/evolution/titan-2.1 history/storyline
history/storyline/break-the-safe innovations/automated-seasonal-events
innovations/content innovations/distributor innovations/sessions
innovations/integration innovations/law master
`;
const OLD_PAGES = SITEMAP.trim().split(SPACE);

describe("the old Universe guide (#1508)", () => {
	const sources = UNIVERSE_REDIRECTS.map(([source]) => source);

	test("every old page has an entry of its own, and only one", () => {
		expect(OLD_PAGES).toHaveLength(159);
		expect(sources.slice(0, -1).toSorted()).toEqual(
			OLD_PAGES.map((page) => `/universe/${page}`).toSorted()
		);
	});

	test("each one leads to a docs page, and to a heading that is there", () => {
		const pages = docsPages();
		for (const [source, destination] of UNIVERSE_REDIRECTS) {
			const [page = "", anchor] = destination.split("#");
			expect(pages.has(page), source).toBe(true);
			expect(!anchor || pages.get(page)?.has(anchor), source).toBe(true);
		}
	});

	test("a game mode with a heading of its own is led there", () => {
		const page = "/docs/servers/game-modes";
		const headings = docsPages().get(page);
		const modes = UNIVERSE_REDIRECTS.map(([source, destination]) => ({
			destination,
			name: source.split("/").at(-1) ?? "",
			source,
		})).filter(
			({ name, source }) =>
				source.startsWith("/universe/gamemodes/") && headings?.has(name)
		);
		expect(modes.length).toBeGreaterThan(5);
		for (const { destination, name, source } of modes) {
			expect(destination, source).toBe(`${page}#${name}`);
		}
	});

	test("the catch-all comes last and takes what is left", () => {
		expect(UNIVERSE_REDIRECTS.at(-1)).toEqual(["/universe/:path*", "/docs"]);
		const rest = sourcePattern("/universe/:path*");
		expect(rest.test("/universe")).toBe(true);
		expect(rest.test("/universe/items/shop.md")).toBe(true);
		// Next takes the first match: no other catch-all.
		expect(sources.filter((source) => source.includes(":"))).toHaveLength(1);
	});

	test("the site uses the list, in this order", () => {
		const used = LEGACY_REDIRECTS.filter(([source]) =>
			source.startsWith("/universe")
		);
		expect(used).toEqual(UNIVERSE_REDIRECTS);
	});
});

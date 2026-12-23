/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { LIVE_TOPICS } from "@hype/contracts/live";
import { partialMatchKey } from "@tanstack/react-query";

// biome-ignore lint/performance/noNamespaceImport: the test walks every exported key
import * as queryKeys from "@/lib/live/query-keys";
import {
	isLiveKey,
	keysForHint,
	LIVE_TOPIC_KEYS,
	liveScopesOfKey,
	liveTopicsOfKey,
} from "@/lib/live/topics";

const SRC = new URL("../../", import.meta.url);

/** Every poll of the audit (hype-live AUDIT.md section 1), now live. */
const CONVERTED = [
	"components/admin/activity-panel.tsx",
	"components/casino/giveaway-detail.tsx",
	"components/casino/giveaways-lobby.tsx",
	"components/casino/lottery-game.tsx",
	"components/casino/lottery-participants.tsx",
	"components/casino/safe-game.tsx",
	"components/challenges/challenges-hub.tsx",
	"components/challenges/leaderboard-dialog.tsx",
	"components/coinflip/coinflip-lobby.tsx",
	"components/coinflip/coinflip-view.tsx",
	"components/coinflip/jackpot-view.tsx",
	"components/commerce/admin-orders.tsx",
	"components/commerce/orders-view.tsx",
	"components/contracts-hub/contracts-hub-page.tsx",
	"components/core/activity-feed.tsx",
	"components/events/comments.tsx",
	"components/events/events-home.tsx",
	"components/events/upcoming.tsx",
	"components/forum/thread-feed.tsx",
	"components/home-widgets/widgets/events.tsx",
	"components/home-widgets/widgets/friends.tsx",
	"components/home-widgets/widgets/guild-parts.tsx",
	"components/home-widgets/widgets/servers.tsx",
	"components/home-widgets/widgets/tracked.tsx",
	"components/market/trading-views.tsx",
	"components/servers/admin/game-api/sync-card.tsx",
	"components/servers/admin/logs-panel.tsx",
	"components/servers/admin/rcon-panel.tsx",
	"components/servers/admin/rcon/rcon-queries.ts",
	"components/servers/server-browser.tsx",
	"components/servers/server-detail.tsx",
	"components/social/feed.tsx",
	"components/social/use-live-counts.ts",
	"components/tradebot/admin/orders-tab.tsx",
	"components/tradebot/admin/trade-cases-tab.tsx",
	"components/tradebot/panel/use-bot-order.ts",
	"hooks/use-me.ts",
	"hooks/use-news.ts",
];

/**
 * Polls that stay: chat has its own stream (irc-chat branch; the channel list
 * poll moved from chat-app.tsx to use-chat-channels.ts),
 * `use-cursor-list.tsx` only passes its caller's interval through, and two
 * polls follow the clock or a job that no live topic reports: in-game news
 * states (Live, Scheduled) and the map capture rig's progress.
 */
const NOT_LIVE = new Set([
	"components/admin/news/in-game-news.tsx",
	"components/chat/chat-app.tsx",
	"components/chat/use-channel-feed.ts",
	"components/chat/use-chat-channels.ts",
	"components/market/use-cursor-list.tsx",
	"components/map-db/admin/use-map-admin.ts",
]);

/**
 * Later polls on livePoll (so they back off and honour Retry-After) with their
 * own query keys, which no live topic refreshes yet. A new livePoll user goes
 * in CONVERTED (keys from query-keys, reachable from a topic) or here.
 */
const OWN_KEYS = new Set([
	"components/admin/admin-sidebar.tsx",
	"components/arcade/climb/use-climb-board.ts",
	"components/chat/use-sponsor-line.ts",
	"components/commerce/admin-metal-orders.tsx",
	"components/commerce/daily-deals/use-daily-deals.ts",
	"components/commerce/exchange/manual-trade.tsx",
	"components/commerce/front/shop-shelves.tsx",
	"components/contracts-hub/team-contracts-now.tsx",
	"components/home-widgets/widgets/hunt.tsx",
	"components/items/drops/drops-view.tsx",
	"components/items/drops/use-drops-feed.ts",
	"components/legends/legends-boss-stats.tsx",
	"components/legends/legends-fight-news.tsx",
	"components/market/market-browser.tsx",
	"components/secret-santa/use-santa.ts",
	"components/security/two-step/use-two-step.ts",
	"components/servers/admin/builds-panel.tsx",
	"components/servers/admin/map-pools/pool-queries.ts",
	"components/servers/admin/hosts/host-queries.ts",
	"components/servers/admin/templates/template-queries.ts",
	"components/servers/play/live-now.tsx",
	"components/servers/server-lobby.tsx",
	"components/site/play-counts.ts",
	"components/social/profile-sponsored-slot.tsx",
	"components/stats/item-counter.tsx",
	"components/supply/admin/orders-queue.tsx",
	"components/supply/admin/rotation/use-rotation.ts",
	"components/supply/hooks.ts",
	"components/titles/titles-view.tsx",
	"components/tradebot/panel/use-bot-config.ts",
	"components/workshop/publish-panel.tsx",
	"components/xmas/advent/advent-calendar.tsx",
]);

const SOURCE_FILE = /\.tsx?$/;
const POLL_LINE = /^\s*refetchInterval:/;
/** `livePoll(` or `livePoll<Data>(`. */
const LIVE_POLL_CALL = /livePoll(<[^>]*>)?\(/;

/** The site's own `src`, then the pages it shares with Titan Desktop (#677). */
const ROOTS = [SRC, new URL("../../../packages/site/src/", SRC)];

const read = (file: string) => {
	const url = ROOTS.map((root) => new URL(file, root)).find(existsSync);
	return readFileSync(url ?? new URL(file, SRC), "utf8");
};

const sourceFiles = (dir: string): string[] =>
	ROOTS.filter((root) => existsSync(new URL(dir, root))).flatMap((root) =>
		(readdirSync(new URL(dir, root), { recursive: true }) as string[])
			.map((f) => `${dir}/${f.replaceAll("\\", "/")}`)
			.filter((f) => SOURCE_FILE.test(f) && !f.includes(".test."))
	);

/** Keys of every topic rule. */
const TOPIC_KEYS = Object.values(LIVE_TOPIC_KEYS).flatMap((rules) =>
	rules.map((rule) => rule.key)
);

describe("live topic table", () => {
	test("every topic of the contract refreshes at least one query", () => {
		for (const topic of LIVE_TOPICS) {
			expect(LIVE_TOPIC_KEYS[topic].length).toBeGreaterThan(0);
		}
		expect(Object.keys(LIVE_TOPIC_KEYS).sort()).toEqual(
			[...LIVE_TOPICS].sort()
		);
	});

	test("every live query key is reachable from a topic", () => {
		for (const [name, value] of Object.entries(queryKeys)) {
			const key =
				typeof value === "function"
					? (value as (...args: string[]) => readonly unknown[])(
							...Array.from({ length: value.length }, () => "x")
						)
					: value;
			// A group prefix (e.g. every giveaway query, for invalidating them
			// all after a mutation) counts when a topic refreshes a key under it.
			const reachable =
				isLiveKey(key) ||
				TOPIC_KEYS.some((topicKey) => partialMatchKey(topicKey, key));
			expect({ name, reachable }).toEqual({ name, reachable: true });
		}
	});

	test("an id narrows a key to one record", () => {
		expect(keysForHint({ id: "12", topic: "coinflips" })).toEqual([
			queryKeys.COINFLIP_LOBBY_KEY,
			queryKeys.coinflipDetailKey(12),
		]);
		// Not a coinflip number: every coinflip is refreshed.
		expect(keysForHint({ id: "x", topic: "coinflips" })).toEqual([
			queryKeys.COINFLIP_LOBBY_KEY,
			queryKeys.COINFLIP_DETAIL_KEY,
		]);
		expect(keysForHint({ id: "set:abc", topic: "challenge-boards" })).toEqual([
			queryKeys.challengeBoardKey("set", "abc"),
		]);
		expect(keysForHint({ id: "abc", topic: "challenge-boards" })).toEqual([
			queryKeys.CHALLENGE_BOARD_KEY,
		]);
		expect(keysForHint({ id: "s1", topic: "servers" })).toEqual([
			queryKeys.SERVER_BROWSER_KEY,
			queryKeys.serverDetailKey("s1"),
		]);
		expect(keysForHint({ id: "e1", topic: "events" })).toContainEqual(
			queryKeys.eventCommentsKey("e1")
		);
		expect(keysForHint({ topic: "jackpot" })).toEqual([queryKeys.JACKPOT_KEY]);
		// A like asks for that post's numbers, never for the feed again.
		expect(keysForHint({ id: "p1", topic: "post-counts" })).toEqual([
			queryKeys.postCountsKey("p1"),
		]);
		expect(keysForHint({ topic: "reply-counts" })).toEqual([
			queryKeys.REPLY_COUNTS_KEY,
		]);
	});

	test("a key belongs to its topic's scope", () => {
		expect(liveScopesOfKey(queryKeys.ME_QUERY_KEY)).toEqual(["own"]);
		expect(liveScopesOfKey(queryKeys.serverBrowserKey("eu"))).toEqual([
			"public",
		]);
		expect(liveScopesOfKey(queryKeys.adminGameSyncKey("s1"))).toEqual([
			"admin",
		]);
		expect(liveScopesOfKey(queryKeys.postCountsKey("p1"))).toEqual(["public"]);
		expect(liveScopesOfKey(queryKeys.replyCountsKey("c1"))).toEqual(["own"]);
		expect(liveTopicsOfKey(queryKeys.safeAttemptsKey("s", "c"))).toEqual([
			"safe",
		]);
		// The social feed's loaded pages are not refreshed by hints.
		expect(isLiveKey(["social", "feed", "all", "all"])).toBe(false);
		expect(isLiveKey(["servers", "admin", "config"])).toBe(false);
	});

	test("a new notification refreshes the open notification lists, not only the badge", () => {
		expect(keysForHint({ topic: "me" })).toEqual([
			queryKeys.ME_QUERY_KEY,
			queryKeys.NOTIFICATIONS_KEY,
		]);
		for (const list of ["center", "summary", "popover"]) {
			expect(
				liveTopicsOfKey([...queryKeys.NOTIFICATIONS_KEY, list, {}])
			).toEqual(["me"]);
		}
	});
});

describe("live queries in the components", () => {
	const files = [...sourceFiles("components"), ...sourceFiles("hooks")];

	test("every poll is live (except chat, which has its own stream)", () => {
		for (const file of files) {
			if (NOT_LIVE.has(file)) {
				continue;
			}
			const source = read(file);
			for (const line of source.split("\n")) {
				if (POLL_LINE.test(line)) {
					expect({ file, line: line.trim() }).toEqual({
						file,
						line: expect.stringContaining("livePoll") as unknown as string,
					});
				}
			}
		}
	});

	test("every audited poll was converted and takes its key from query-keys", () => {
		for (const file of CONVERTED) {
			const source = read(file);
			expect({ file, livePoll: LIVE_POLL_CALL.test(source) }).toEqual({
				file,
				livePoll: true,
			});
			expect({
				file,
				keys: source.includes('from "@/lib/live/query-keys"'),
			}).toEqual({ file, keys: true });
		}
		const live = files.filter(
			(f) => !NOT_LIVE.has(f) && LIVE_POLL_CALL.test(read(f))
		);
		expect(live.filter((f) => !OWN_KEYS.has(f)).sort()).toEqual(
			[...CONVERTED].sort()
		);
		for (const file of OWN_KEYS) {
			expect({ file, livePoll: live.includes(file) }).toEqual({
				file,
				livePoll: true,
			});
		}
	});
});

/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import {
	LIVE_OWN_TOPICS,
	LIVE_PUBLIC_TOPICS,
	LIVE_TOPICS,
} from "@hype/contracts/live";

import {
	JUST_LOADED_MS,
	justLoaded,
	type LiveTarget,
	liveTargetKey,
	liveTopics,
	matchesLiveTarget,
} from "./live-topics";
import { apiKey, infiniteKey, keys, paths } from "./query-keys";

/** Topics whose hints refresh `queryKey` (with and without a record id). */
function topicsReaching(queryKey: readonly unknown[], id = "x1"): string[] {
	return LIVE_TOPICS.filter((topic) => {
		const entry = liveTopics[topic];
		if (!entry) {
			return false;
		}
		const targets: LiveTarget[] = [
			...entry.targets(undefined),
			...entry.targets(id),
		];
		return targets.some((target) => matchesLiveTarget(queryKey, target));
	});
}

describe("native live topic table", () => {
	test("every key of a screen that used to poll is reached by a topic", () => {
		expect(topicsReaching(keys.servers())).toEqual(["servers"]);
		expect(topicsReaching(apiKey(paths.playerCount))).toEqual(["servers"]);
		expect(topicsReaching(keys.server("x1"))).toEqual(["servers"]);
		expect(topicsReaching(keys.events())).toEqual(["events"]);
		expect(topicsReaching(keys.giveaways())).toEqual(["giveaways"]);
		expect(topicsReaching(keys.lottery())).toEqual(["lottery"]);
		expect(topicsReaching(apiKey(paths.lotteryMine("x1")))).toEqual([
			"lottery",
		]);
	});

	test("a record hint reaches that record, its list and nothing else", () => {
		const targets = liveTopics.servers?.targets("abc") ?? [];
		const hit = (key: readonly unknown[]) =>
			targets.some((target) => matchesLiveTarget(key, target));
		expect(hit(keys.server("abc"))).toBe(true);
		expect(hit(keys.servers())).toBe(true);
		expect(hit(keys.favoriteServers())).toBe(true);
		expect(hit(keys.server("other"))).toBe(false);
		const event = liveTopics.events?.targets("e1") ?? [];
		expect(
			event.some((t) =>
				matchesLiveTarget(apiKey(`${paths.event("e1")}/comments`), t)
			)
		).toBe(true);
		expect(event.some((t) => matchesLiveTarget(keys.event("e2"), t))).toBe(
			false
		);
	});

	test("a giveaway hint reaches a page that was opened by its number", () => {
		const targets = liveTopics.giveaways?.targets("abc") ?? [];
		for (const key of [
			keys.giveaway("42"),
			keys.giveaway("abc"),
			keys.giveaways(),
		]) {
			expect(targets.some((t) => matchesLiveTarget(key, t))).toBe(true);
		}
	});

	test("a whole-topic hint reaches every record and query variant", () => {
		const targets = liveTopics.servers?.targets(undefined) ?? [];
		for (const key of [
			keys.server("any"),
			apiKey(paths.servers, { region: "sg" }),
			apiKey(paths.playerCount),
		]) {
			expect(targets.some((t) => matchesLiveTarget(key, t))).toBe(true);
		}
	});

	test("own topics refresh the viewer's data, including infinite lists", () => {
		expect(topicsReaching(keys.me())).toEqual(["me"]);
		expect(topicsReaching(keys.notifications())).toEqual(["me"]);
		expect(topicsReaching(keys.trades("inbox"))).toEqual(["trades"]);
		expect(topicsReaching(keys.tradeCounts())).toEqual(["trades"]);
		expect(topicsReaching(apiKey(paths.contractsMine))).toEqual(["contracts"]);
	});

	test("public hints never touch the viewer's private reads", () => {
		const own = [
			keys.me(),
			keys.notifications(),
			keys.inventory(),
			keys.tradeCounts(),
			infiniteKey(paths.trades, { box: "inbox" }),
		];
		for (const topic of LIVE_PUBLIC_TOPICS) {
			const entry = liveTopics[topic];
			const targets = entry
				? [...entry.targets(undefined), ...entry.targets("x")]
				: [];
			for (const key of own) {
				expect(targets.some((t) => matchesLiveTarget(key, t))).toBe(false);
			}
		}
		expect(LIVE_OWN_TOPICS.length).toBeGreaterThan(0);
	});

	test("a path prefix matches whole segments only", () => {
		const target = { below: true, path: "/api/servers" };
		expect(matchesLiveTarget(apiKey("/api/servers/1"), target)).toBe(true);
		expect(matchesLiveTarget(apiKey("/api/serversx"), target)).toBe(false);
		expect(matchesLiveTarget(["other", "/api/servers"], target)).toBe(false);
	});

	test("target keys tell exact and prefix targets apart", () => {
		expect(liveTargetKey({ path: "/a" })).not.toBe(
			liveTargetKey({ below: true, path: "/a" })
		);
	});
});

describe("justLoaded (the first resync of a start)", () => {
	const now = 1_000_000;
	const state = (over: Partial<Parameters<typeof justLoaded>[0]>) => ({
		dataUpdatedAt: now - 500,
		fetchStatus: "idle",
		isInvalidated: false,
		...over,
	});

	test("reads of this start are not fetched twice", () => {
		expect(justLoaded(state({}), now)).toBe(true);
		expect(
			justLoaded(state({ dataUpdatedAt: 0, fetchStatus: "fetching" }), now)
		).toBe(true);
	});

	test("older, never loaded, waiting and outdated reads are refreshed", () => {
		for (const over of [
			{ dataUpdatedAt: now - JUST_LOADED_MS },
			{ dataUpdatedAt: 0 },
			{ dataUpdatedAt: 0, fetchStatus: "paused" },
			{ isInvalidated: true },
		]) {
			expect(justLoaded(state(over), now)).toBe(false);
		}
	});
});

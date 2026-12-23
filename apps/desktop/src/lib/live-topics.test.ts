/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { LIVE_TOPICS } from "@hype/contracts/live";
import { createFakeTimers } from "@hype/contracts/live-fake-timers";
import { createHintDispatcher } from "@hype/contracts/live-hints";
import type { QueryKey } from "@tanstack/react-query";

import { keys } from "./keys";
import { liveTargetKey, liveTopics, SERVERS_MIN_GAP_MS } from "./live-topics";

describe("desktop live topic table", () => {
	test("the server list (the desktop's only poll) is reached by servers hints", () => {
		expect(liveTopics.servers?.targets(undefined)).toEqual([keys.servers]);
		expect(liveTopics.servers?.targets("srv1")).toEqual([keys.servers]);
	});

	test("me hints refresh the account and its notifications", () => {
		expect(liveTopics.me?.targets(undefined)).toEqual([
			keys.account,
			keys.notifications,
		]);
	});

	test("a section seen on another device refreshes the counters (#1559)", () => {
		for (const topic of ["contracts", "news", "trades"] as const) {
			expect(liveTopics[topic]?.targets(undefined)).toEqual([keys.news]);
		}
	});

	test("only servers, me and the counters are shown on the desktop", () => {
		const shown = LIVE_TOPICS.filter((topic) => liveTopics[topic] !== null);
		expect(shown.toSorted()).toEqual([
			"contracts",
			"me",
			"news",
			"servers",
			"trades",
		]);
	});

	test("a burst of server hints refreshes the list once per gap", () => {
		const timers = createFakeTimers();
		const runs: QueryKey[][] = [];
		const dispatcher = createHintDispatcher({
			apply: (targets) => runs.push(targets),
			now: timers.now,
			table: liveTopics,
			targetKey: liveTargetKey,
			timers,
		});
		dispatcher.hints([
			{ id: "a", topic: "servers" },
			{ id: "b", topic: "servers" },
		]);
		dispatcher.hints([{ id: "c", topic: "servers" }]);
		expect(runs).toEqual([[keys.servers]]);
		timers.advance(SERVERS_MIN_GAP_MS);
		expect(runs).toEqual([[keys.servers], [keys.servers]]);
	});
});

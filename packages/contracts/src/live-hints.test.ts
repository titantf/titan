import { describe, expect, test } from "bun:test";

import { LIVE_TOPICS } from "./live";
import { createFakeTimers } from "./live-fake-timers";
import type { LiveTopicTable } from "./live-hints";
import { createHintDispatcher } from "./live-hints";

const nothing = Object.fromEntries(
	LIVE_TOPICS.map((t) => [t, null])
) as LiveTopicTable<string>;

/** servers is throttled to one run per 10 s, lottery runs at once. */
const table: LiveTopicTable<string> = {
	...nothing,
	lottery: { targets: () => ["lottery"] },
	servers: {
		minGapMs: 10_000,
		targets: (id: string | undefined) =>
			id ? ["servers", `server:${id}`] : ["servers", "server:*"],
	},
};

function setup() {
	const timers = createFakeTimers(1_000_000);
	const runs: string[][] = [];
	const dispatcher = createHintDispatcher({
		apply: (targets) => runs.push(targets),
		now: timers.now,
		table,
		targetKey: (t) => t,
		timers,
	});
	return { dispatcher, runs, timers };
}

describe("hint dispatcher", () => {
	test("topics the client does not show are ignored", () => {
		const t = setup();
		t.dispatcher.hints([{ topic: "safe" }, { topic: "admin-rcon" }]);
		expect(t.runs).toEqual([]);
	});

	test("targets of one frame are applied once, de-duplicated", () => {
		const t = setup();
		t.dispatcher.hints([
			{ id: "a", topic: "servers" },
			{ id: "b", topic: "servers" },
			{ topic: "lottery" },
		]);
		expect(t.runs).toEqual([["servers", "server:a", "server:b", "lottery"]]);
	});

	test("a throttled topic runs at most once per gap, merging the rest", () => {
		const t = setup();
		t.dispatcher.hints([{ id: "a", topic: "servers" }]);
		t.timers.advance(2000);
		t.dispatcher.hints([{ id: "b", topic: "servers" }]);
		t.timers.advance(1000);
		t.dispatcher.hints([{ id: "c", topic: "servers" }, { topic: "lottery" }]);
		expect(t.runs).toEqual([["servers", "server:a"], ["lottery"]]);
		t.timers.advance(6999);
		expect(t.runs).toHaveLength(2);
		t.timers.advance(1);
		expect(t.runs[2]).toEqual(["servers", "server:b", "server:c"]);
	});

	test("a whole-topic hint replaces pending record hints", () => {
		const t = setup();
		t.dispatcher.hints([{ id: "a", topic: "servers" }]);
		t.dispatcher.hints([{ id: "b", topic: "servers" }]);
		t.dispatcher.hints([{ topic: "servers" }]);
		t.timers.advance(10_000);
		expect(t.runs).toEqual([
			["servers", "server:a"],
			["servers", "server:*"],
		]);
	});

	test("all applies every shown topic and drops what was waiting", () => {
		const t = setup();
		t.dispatcher.hints([{ id: "a", topic: "servers" }]);
		t.dispatcher.hints([{ id: "b", topic: "servers" }]);
		t.dispatcher.all();
		expect(t.runs[1]).toEqual(["servers", "server:*", "lottery"]);
		t.timers.advance(60_000);
		expect(t.runs).toHaveLength(2);
	});

	test("dispose cancels trailing runs", () => {
		const t = setup();
		t.dispatcher.hints([{ id: "a", topic: "servers" }]);
		t.dispatcher.hints([{ id: "b", topic: "servers" }]);
		t.dispatcher.dispose();
		t.timers.advance(60_000);
		expect(t.runs).toHaveLength(1);
		expect(t.timers.pending).toBe(0);
	});
});

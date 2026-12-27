/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import {
	QueryClient,
	type QueryKey,
	QueryObserver,
} from "@tanstack/react-query";
import {
	COINFLIP_LOBBY_KEY,
	challengeBoardKey,
	coinflipDetailKey,
	ME_QUERY_KEY,
} from "@/lib/live/query-keys";
import { LIVE_PAUSED_META } from "@/lib/live/topics";
import { createLiveCacheSync } from "./cache-sync";

/** Lets invalidations, fetches and TanStack's batched notifications finish. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

/** A mounted query that counts its fetches. */
function watch(
	client: QueryClient,
	queryKey: QueryKey,
	meta?: Record<string, unknown>
) {
	let calls = 0;
	const observer = new QueryObserver(client, {
		meta,
		queryFn: () => {
			calls += 1;
			return Promise.resolve(calls);
		},
		queryKey,
		retry: false,
		staleTime: Number.POSITIVE_INFINITY,
	});
	const stop = observer.subscribe(() => undefined);
	return { fetches: () => calls, stop };
}

async function setup() {
	const client = new QueryClient();
	let hidden = false;
	const sync = createLiveCacheSync(client, () => hidden);
	const lobby = watch(client, COINFLIP_LOBBY_KEY);
	const five = watch(client, coinflipDetailKey(5));
	const six = watch(client, coinflipDetailKey(6));
	const me = watch(client, ME_QUERY_KEY);
	const other = watch(client, ["servers", "admin", "config"]);
	await settle();
	return {
		client,
		hide: (value: boolean) => {
			hidden = value;
		},
		lobby,
		me,
		other,
		five,
		six,
		sync,
	};
}

describe("live hints in the query cache", () => {
	test("a hint refetches its topic's queries, narrowed by id", async () => {
		const t = await setup();
		expect(t.lobby.fetches()).toBe(1);
		t.sync.hints([
			{ id: "5", topic: "coinflips" },
			{ id: "5", topic: "coinflips" },
		]);
		await settle();
		expect(t.lobby.fetches()).toBe(2);
		expect(t.five.fetches()).toBe(2);
		expect(t.six.fetches()).toBe(1);
		expect(t.me.fetches()).toBe(1);
		expect(t.other.fetches()).toBe(1);
	});

	test("a paused view ignores hints and catch-ups", async () => {
		const client = new QueryClient();
		const sync = createLiveCacheSync(client, () => false);
		const board = watch(client, challengeBoardKey("set", "a"), {
			...LIVE_PAUSED_META,
		});
		await settle();
		sync.hints([{ id: "set:a", topic: "challenge-boards" }]);
		sync.resync();
		await settle();
		expect(board.fetches()).toBe(1);
	});

	test("resync refetches every live query and nothing else", async () => {
		const t = await setup();
		t.sync.resync();
		await settle();
		expect(t.lobby.fetches()).toBe(2);
		expect(t.six.fetches()).toBe(2);
		expect(t.me.fetches()).toBe(2);
		expect(t.other.fetches()).toBe(1);
	});

	test("the page's first stream refetches only what the page did not ask for", async () => {
		const client = new QueryClient();
		// Came with the page, which may have been kept for a while.
		client.setQueryData(ME_QUERY_KEY, 0);
		const early = watch(client, coinflipDetailKey(5));
		const sync = createLiveCacheSync(client, () => false);
		const lobby = watch(client, COINFLIP_LOBBY_KEY);
		const me = watch(client, ME_QUERY_KEY);
		await settle();
		expect(me.fetches()).toBe(0);
		sync.started();
		await settle();
		expect(me.fetches()).toBe(1);
		expect(early.fetches()).toBe(1);
		expect(lobby.fetches()).toBe(1);
		// A catch-up later on is for everything.
		sync.resync();
		await settle();
		expect(lobby.fetches()).toBe(2);
		sync.stop();
	});

	test("a hidden tab marks queries stale and fetches them when shown", async () => {
		const t = await setup();
		t.hide(true);
		t.sync.hints([{ topic: "me" }]);
		await settle();
		expect(t.me.fetches()).toBe(1);
		t.hide(false);
		t.sync.shown();
		await settle();
		expect(t.me.fetches()).toBe(2);
		expect(t.lobby.fetches()).toBe(1);
		// Shown again with nothing new: no fetch.
		t.sync.shown();
		await settle();
		expect(t.me.fetches()).toBe(2);
	});

	test("losing the stream refetches what it covered, at once", async () => {
		const t = await setup();
		t.sync.state({ scopes: ["public"], status: "open" });
		// A blip (connecting) changes nothing yet.
		t.sync.state({ scopes: ["public"], status: "connecting" });
		await settle();
		expect(t.lobby.fetches()).toBe(1);
		t.sync.state({ scopes: ["public"], status: "fallback" });
		await settle();
		// Public queries were covered: refetched (and their timers re-armed).
		expect(t.lobby.fetches()).toBe(2);
		// `me` (own) was not covered: it kept polling, nothing to do.
		expect(t.me.fetches()).toBe(1);
		// Still in fallback: no refetch again.
		t.sync.state({ scopes: ["public"], status: "fallback" });
		await settle();
		expect(t.lobby.fetches()).toBe(2);
	});

	test("a session that lost a scope refetches that scope's queries", async () => {
		const t = await setup();
		t.sync.state({ scopes: ["public", "own"], status: "open" });
		t.sync.state({ scopes: ["public"], status: "open" });
		await settle();
		expect(t.me.fetches()).toBe(2);
		expect(t.lobby.fetches()).toBe(1);
	});
});

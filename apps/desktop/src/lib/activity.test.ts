import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { QueryClient, QueryObserver } from "@tanstack/react-query";

import { activityOf, catchUp, inFront, pollEvery, watchHost } from "./activity";
import { keys } from "./keys";

describe("activityOf", () => {
	test("hidden wins over everything", () => {
		expect(activityOf({ focused: true, hidden: true, playing: false })).toBe(
			"hidden"
		);
		expect(activityOf({ focused: false, hidden: true, playing: true })).toBe(
			"hidden"
		);
	});

	test("out of focus is quiet only while TF2 runs", () => {
		expect(activityOf({ focused: false, hidden: false, playing: true })).toBe(
			"quiet"
		);
		expect(activityOf({ focused: false, hidden: false, playing: false })).toBe(
			"active"
		);
	});

	test("in front is active, TF2 or not", () => {
		expect(activityOf({ focused: true, hidden: false, playing: true })).toBe(
			"active"
		);
	});
});

describe("watchHost", () => {
	const page = globalThis.document;
	const stops: (() => void)[] = [];

	beforeEach(() => {
		// WebView2 says so even when the window never had the focus.
		globalThis.document = {
			hasFocus: () => true,
			visibilityState: "visible",
		} as Document;
	});

	afterEach(() => {
		for (const stop of stops.splice(0)) {
			stop();
		}
		globalThis.document = page;
	});

	/** A launcher window with `front` as Windows' answer. */
	async function open(front: boolean, every = 60_000) {
		const windows = { asked: 0, front };
		let change = () => undefined as unknown;
		const host = await watchHost(
			{
				inFront: () => {
					windows.asked += 1;
					return Promise.resolve(windows.front);
				},
				onFocusChanged: (heard) => {
					change = heard;
					return Promise.resolve(() => undefined);
				},
			},
			every
		);
		stops.push(host.stop);
		return { ask: host.ask, change: () => change(), windows };
	}

	test("a window that opens in front is in front, and asks once", async () => {
		const { windows } = await open(true, 1);
		await new Promise((done) => setTimeout(done, 20));
		expect(inFront()).toBe(true);
		expect(windows.asked).toBe(1);
	});

	test("a focus event of a window behind the game changes nothing", async () => {
		const { change, windows } = await open(false);
		expect(inFront()).toBe(false);
		await change();
		expect(inFront()).toBe(false);
		windows.front = true;
		await change();
		expect(inFront()).toBe(true);
	});

	test("coming to the front without an event is noticed", async () => {
		const { windows } = await open(false, 1);
		windows.front = true;
		await new Promise((done) => setTimeout(done, 50));
		expect(inFront()).toBe(true);
	});

	test("shown again from the tray behind the game, it is asked anew", async () => {
		const { ask, windows } = await open(true);
		windows.front = false;
		await ask();
		expect(inFront()).toBe(false);
	});

	test("no answer keeps the page as it was: in front", async () => {
		const host = await watchHost({
			inFront: () => Promise.reject(new Error("gone")),
			onFocusChanged: () => Promise.resolve(() => undefined),
		});
		stops.push(host.stop);
		expect(inFront()).toBe(true);
	});
});

describe("pollEvery", () => {
	test("in front keeps the usual rate", () => {
		expect(pollEvery("active", 2000, 15_000)).toBe(2000);
		expect(pollEvery("active", 30_000, false)).toBe(30_000);
	});

	test("quiet slows down or stops", () => {
		expect(pollEvery("quiet", 2000, 15_000)).toBe(15_000);
		expect(pollEvery("quiet", 30_000, false)).toBe(false);
	});

	test("quiet is never faster than the usual rate", () => {
		expect(pollEvery("quiet", 60_000, 15_000)).toBe(60_000);
	});

	test("hidden stops polling", () => {
		expect(pollEvery("hidden", 2000, 15_000)).toBe(false);
	});
});

describe("catchUp", () => {
	/** A query on screen that counts how often it is asked. */
	async function shown(client: QueryClient, queryKey: readonly string[]) {
		const asked = { times: 0 };
		const observer = new QueryObserver(client, {
			queryFn: () => {
				asked.times += 1;
				return asked.times;
			},
			queryKey,
			staleTime: Number.POSITIVE_INFINITY,
		});
		const stop = observer.subscribe(() => undefined);
		await client.refetchQueries({ queryKey }, { cancelRefetch: false });
		return { asked, stop };
	}

	test("asks what was polled or marked old once, and nothing else", async () => {
		const client = new QueryClient();
		const servers = await shown(client, keys.servers);
		const account = await shown(client, keys.account);
		const info = await shown(client, keys.info);
		const before = [servers, account, info].map(({ asked }) => asked.times);

		// Hints behind TF2: two for the account, one for the servers.
		await Promise.all(
			[keys.account, keys.servers, keys.account].map((queryKey) =>
				client.invalidateQueries({ queryKey, refetchType: "none" })
			)
		);
		expect(account.asked.times).toBe(before[1] ?? 0);

		await catchUp(client);
		expect(
			[servers, account, info].map(
				({ asked }, i) => asked.times - (before[i] ?? 0)
			)
		).toEqual([1, 1, 0]);

		for (const { stop } of [servers, account, info]) {
			stop();
		}
		client.clear();
	});
});

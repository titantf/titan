// The wake-up registry of the game long-polls and the revs cursor (no
// database): a wake-up is never lost, a listener that closes leaves nothing
// behind, and a shutdown ends every wait.
import { afterEach, describe, expect, test } from "bun:test";
import { LongPollCursor } from "@hype/game-contract";

import { beginDrain, drainListenerCount, resetDrain } from "../../../lib/drain";
import { revsCursor } from "./hold";
import {
	listenForWake,
	rconWakeKey,
	revWakeKey,
	VERSION_WAKE_KEY,
	wakeAllGamePolls,
	wakeGamePolls,
	wakeListenerCount,
} from "./wake";

afterEach(resetDrain);

const VERSION = {
	build: 7,
	buildName: "winter",
	commit: "a1baad9a",
	major: 2,
	minor: 4,
	releasedAt: "2026-12-23T16:04:36.000Z",
	required: false,
	revision: 1,
	version: "2.4.1.7",
};
const A = "76561198000004321";
const B = "76561198000004322";

describe("wake-ups", () => {
	test("a wake-up answers the waiting call, and only on its key", async () => {
		const listener = listenForWake([rconWakeKey("s1")]);
		const waiting = listener.wait(2000);
		expect(wakeGamePolls(rconWakeKey("s2"))).toBe(0);
		expect(wakeGamePolls(rconWakeKey("s1"))).toBe(1);
		expect(await waiting).toBe("wake");
		listener.close();
	});

	test("a wake-up between two waits is kept for the next wait, once", async () => {
		const listener = listenForWake([revWakeKey(A), VERSION_WAKE_KEY]);
		wakeGamePolls(VERSION_WAKE_KEY);
		expect(await listener.wait(2000)).toBe("wake");
		expect(await listener.wait(20)).toBe("timeout");
		listener.close();
	});

	test("without a wake-up the wait ends after its time", async () => {
		const listener = listenForWake([revWakeKey(A)]);
		const started = Date.now();
		expect(await listener.wait(40)).toBe("timeout");
		expect(Date.now() - started).toBeGreaterThanOrEqual(35);
		listener.close();
	});

	test("a call whose client is gone stops waiting", async () => {
		const listener = listenForWake([revWakeKey(A)]);
		const gone = new AbortController();
		const waiting = listener.wait(5000, gone.signal);
		gone.abort();
		expect(await waiting).toBe("abort");
		expect(await listener.wait(5000, gone.signal)).toBe("abort");
		listener.close();
	});

	test("every held call can be woken at once, whatever it listens on", async () => {
		const rcon = listenForWake([rconWakeKey("s1")]);
		const revs = listenForWake([
			revWakeKey(A),
			revWakeKey(B),
			VERSION_WAKE_KEY,
		]);
		const waits = [rcon.wait(5000), revs.wait(5000)];
		// Two calls, although one of them listens on three keys.
		expect(wakeAllGamePolls()).toBe(2);
		expect(await Promise.all(waits)).toEqual(["wake", "wake"]);
		expect(await rcon.wait(20)).toBe("timeout");
		rcon.close();
		revs.close();
		expect(wakeAllGamePolls()).toBe(0);
	});

	test("a shutdown ends every wait, and none starts after it", async () => {
		const listener = listenForWake([rconWakeKey("s1")]);
		const waiting = listener.wait(5000);
		expect(drainListenerCount()).toBe(1);
		expect(beginDrain()).toBe(1);
		expect(await waiting).toBe("drain");
		const started = Date.now();
		expect(await listener.wait(5000)).toBe("drain");
		expect(Date.now() - started).toBeLessThan(500);
		listener.close();
		expect(drainListenerCount()).toBe(0);
	});

	test("a wait that ended by itself leaves no drain listener", async () => {
		const listener = listenForWake([rconWakeKey("s1")]);
		expect(await listener.wait(20)).toBe("timeout");
		const waiting = listener.wait(5000);
		wakeGamePolls(rconWakeKey("s1"));
		expect(await waiting).toBe("wake");
		const gone = new AbortController();
		const aborted = listener.wait(5000, gone.signal);
		gone.abort();
		expect(await aborted).toBe("abort");
		expect(drainListenerCount()).toBe(0);
		listener.close();
	});

	test("a closed listener leaves nothing behind and is not woken", () => {
		const before = wakeListenerCount();
		const listener = listenForWake([
			revWakeKey(A),
			revWakeKey(A),
			revWakeKey(B),
		]);
		expect(wakeListenerCount()).toBe(before + 2);
		listener.close();
		expect(wakeListenerCount()).toBe(before);
		expect(wakeGamePolls(revWakeKey(A))).toBe(0);
	});
});

describe("the revs cursor", () => {
	const revs = {
		[A]: { roles: "0000000000000000", wallet: "1733000000000001" },
		[B]: { roles: "1733000000000004", wallet: "0000000000000000" },
	};

	test("fits the plugin's cursor and starts with the highest rev", () => {
		const cursor = revsCursor(revs, VERSION);
		expect(LongPollCursor.safeParse(cursor).success).toBe(true);
		expect(cursor.startsWith("1733000000000004.")).toBe(true);
		expect(revsCursor({}, VERSION).startsWith("0000000000000000.")).toBe(true);
	});

	test("does not depend on the order of players or sections", () => {
		const shuffled = {
			[B]: { wallet: "0000000000000000", roles: "1733000000000004" },
			[A]: { wallet: "1733000000000001", roles: "0000000000000000" },
		};
		expect(revsCursor(shuffled, VERSION)).toBe(revsCursor(revs, VERSION));
	});

	test("moves with a rev, with who is present and with the build", () => {
		const base = revsCursor(revs, VERSION);
		expect(
			revsCursor(
				{ ...revs, [A]: { ...revs[A], roles: "1733000000000002" } },
				VERSION
			)
		).not.toBe(base);
		expect(revsCursor({ [B]: revs[B] }, VERSION)).not.toBe(base);
		expect(revsCursor(revs, { ...VERSION, required: true })).not.toBe(base);
		expect(revsCursor(revs, { ...VERSION, commit: "b2c3d4e5" })).not.toBe(base);
	});

	test("moves with the server's boosts, and still fits (#6311)", () => {
		const boosted = revsCursor(revs, VERSION, "0123456789ab");
		expect(boosted).not.toBe(revsCursor(revs, VERSION, "ba9876543210"));
		expect(LongPollCursor.safeParse(boosted).success).toBe(true);
	});
});

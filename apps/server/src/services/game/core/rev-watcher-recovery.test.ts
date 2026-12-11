// The game rev watcher must not stay dead after its change stream fails: it
// reopens with backoff from the saved resume token, and when the token has
// left the oplog it bumps everything changed since the last checkpoint.
import { afterEach, beforeAll, describe, expect, test } from "bun:test";

import { GamePlayerRevModel, GameRevCursorModel, mongoose } from "@hype/db";

import { clearGameDb, setupGameTests } from "../testing/setup";
import { registerRevWatch } from "./registry";
import { isHistoryLost } from "./rev-recovery";
import type { ChangeStreamLike, RevWatcher } from "./rev-watcher";
import { startRevWatcher } from "./rev-watcher";

const COLL = "rev_watch_recovery_docs";
let seq = 0;
const nextSteamId = () => {
	seq += 1;
	return String(76_561_199_100_000_000n + BigInt(seq));
};

beforeAll(async () => {
	await setupGameTests();
	await clearGameDb();
	await mongoose.connection.db?.createCollection(COLL).catch(() => undefined);
	registerRevWatch({
		collection: COLL,
		keyOf: (doc) =>
			typeof doc.steamId === "string" ? { steamId: doc.steamId } : null,
		sections: ["wallet"],
	});
}, 60_000);

let watcher: RevWatcher | null = null;
afterEach(async () => {
	await watcher?.close();
	watcher = null;
});

async function eventually(
	check: () => Promise<boolean> | boolean,
	ms = 15_000
) {
	const until = Date.now() + ms;
	while (Date.now() < until) {
		// biome-ignore lint/performance/noAwaitInLoops: polling
		if (await check()) {
			return;
		}
		await new Promise((r) => setTimeout(r, 50));
	}
	throw new Error("timed out");
}

const walletRev = async (steamId: string) =>
	(
		(await GamePlayerRevModel.findOne({ steamId }).lean()) as {
			revs?: { wallet?: string };
		} | null
	)?.revs?.wallet;

/** Emit on the driver's ChangeStream (an EventEmitter) as the driver would. */
const emit = (
	stream: ChangeStreamLike | undefined,
	event: string,
	arg?: unknown
) =>
	(stream as unknown as { emit: (e: string, a?: unknown) => boolean }).emit(
		event,
		arg
	);

/** Start a watcher whose streams the test can reach. */
async function startTracked(backoffInitialMs: number) {
	const streams: ChangeStreamLike[] = [];
	const logs: string[] = [];
	const { db } = mongoose.connection;
	if (!db) {
		throw new Error("no db");
	}
	watcher = await startRevWatcher((msg) => logs.push(msg), {
		backoffInitialMs,
		backoffMaxMs: 2000,
		watch: (pipeline, opts) => {
			const stream = db.watch(pipeline, opts) as unknown as ChangeStreamLike;
			streams.push(stream);
			return stream;
		},
	});
	if (!watcher) {
		throw new Error("watcher did not start");
	}
	return { logs, streams, watcher };
}

/** Write until the stream picks it up (db.watch opens lazily). */
async function seen(steamId: string) {
	const { db } = mongoose.connection;
	await db?.collection(COLL).insertOne({ steamId });
	await eventually(async () => {
		if (await walletRev(steamId)) {
			return true;
		}
		await db
			?.collection(COLL)
			.updateOne({ steamId }, { $set: { touched: Date.now() } });
		return false;
	});
}

describe("rev watcher recovery", () => {
	test("isHistoryLost recognises the non-resumable token errors", () => {
		expect(isHistoryLost({ code: 286 })).toBe(true);
		expect(isHistoryLost({ code: 280 })).toBe(true);
		expect(
			isHistoryLost({
				message:
					"Resume of change stream was not possible, as the resume point may no longer be in the oplog",
			})
		).toBe(true);
		expect(isHistoryLost({ code: 91, message: "shutdown" })).toBe(false);
		expect(isHistoryLost(null)).toBe(false);
	});

	test("a non-resumable error reopens the stream with backoff and changes flow again", async () => {
		const { logs, streams, watcher: w } = await startTracked(50);
		await seen(nextSteamId());
		expect(w.state()).toBe("running");

		// What the driver emits after e.g. PoolClearedOnNetworkError.
		emit(
			streams[0],
			"error",
			Object.assign(new Error("pool cleared"), { code: 0 })
		);
		expect(w.state()).toBe("unavailable");
		await eventually(() => streams.length === 2 && w.state() === "running");
		expect(w.lag().restarts).toBe(1);

		const after = nextSteamId();
		await seen(after);
		expect(await walletRev(after)).toBeTruthy();
		expect(logs.some((l) => l.includes("reopening"))).toBe(true);
	}, 60_000);

	test("an unexpected close reopens too; close() does not", async () => {
		const { streams, watcher: w } = await startTracked(50);
		await seen(nextSteamId());
		emit(streams[0], "close");
		await eventually(() => streams.length === 2 && w.state() === "running");
		await w.close();
		watcher = null;
		await new Promise((r) => setTimeout(r, 300));
		expect(streams.length).toBe(2);
		expect(w.state()).toBe("unavailable");
	}, 60_000);

	test("history lost: the token is dropped and changes made while down are bumped", async () => {
		const { logs, streams, watcher: w } = await startTracked(400);
		await seen(nextSteamId());
		await eventually(async () =>
			Boolean(await GameRevCursorModel.exists({ resumeToken: { $ne: null } }))
		);

		emit(
			streams[0],
			"error",
			Object.assign(new Error("ChangeStreamHistoryLost"), { code: 286 })
		);
		// Written once the failed stream is closed and before the reopen
		// (backoff 400 ms): only the catch-up can see it.
		await eventually(() => streams[0]?.closed === true);
		const missed = nextSteamId();
		await mongoose.connection.db
			?.collection(COLL)
			.insertOne({ steamId: missed });

		await eventually(() => logs.some((l) => l.includes("resume token lost")));
		expect(await walletRev(missed)).toBeTruthy();
		expect(streams.length).toBe(2);
		await eventually(() => w.state() === "running");
		// The new stream started from now (no resumeAfter with the dead token).
		const later = nextSteamId();
		await seen(later);
	}, 60_000);
});

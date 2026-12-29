// The hold of the game long-polls without HTTP, against the test database
// and its change stream: what keeps a held call from going deaf when the
// stream behind its wake-ups is not running, and what a shutdown does to it.
import { afterAll, afterEach, describe, expect, test } from "bun:test";
import { mongoose } from "@hype/db";

const { setupGameTests } = await import("../testing/setup");
const { createSimServer } = await import("../testing/sim");

const app = await setupGameTests();
const { beginDrain, drainListenerCount, resetDrain } = await import(
	"../../../lib/drain"
);
const { liveFeedState, startLive, stopLive } = await import(
	"../../live/runtime"
);
const { queueRconCommand } = await import("../../servers/game");
const { holdRcon } = await import("./hold");
const { wakeListenerCount } = await import("./wake");

const { sleep } = await import("../../live/test-helpers");
const live = () => liveFeedState() === "live";

/** Start the hint feed and wait until it delivers. */
async function feedUp(): Promise<void> {
	await startLive();
	const deadline = Date.now() + 10_000;
	while (!live() && Date.now() < deadline) {
		// biome-ignore lint/performance/noAwaitInLoops: wait for the change stream
		await sleep(50);
	}
	expect(liveFeedState()).toBe("live");
}

/** Wait until a held call waits: its first read takes long on a busy machine. */
async function callHeld(): Promise<void> {
	const deadline = Date.now() + 10_000;
	while (drainListenerCount() === 0 && Date.now() < deadline) {
		// biome-ignore lint/performance/noAwaitInLoops: wait for the first read
		await sleep(20);
	}
}

/** A registered server: its id as the hold takes it and as the queue takes it. */
async function server() {
	const sim = await createSimServer(app);
	return {
		id: new mongoose.Types.ObjectId(sim.serverId),
		serverId: sim.serverId,
	};
}

afterEach(async () => {
	resetDrain();
	await stopLive();
	// Every answered call gave back its wake-up listener.
	expect(wakeListenerCount()).toBe(0);
});

afterAll(async () => {
	await stopLive();
});

describe("while the change stream is not running", () => {
	test("a held call looks again by itself, so it is late and not deaf", async () => {
		expect(liveFeedState()).toBe("stopped");
		const { id, serverId } = await server();
		const started = Date.now();
		const held = holdRcon(id, { live, recheckMs: 100, wait: 5 });
		await sleep(250);
		const command = await queueRconCommand({ command: "status", serverId });
		const answer = await held;
		expect(answer.items.map((item) => item.id)).toEqual([String(command._id)]);
		expect(Date.now() - started).toBeLessThan(2000);
	});

	test("a call that was already held when the stream stopped looks again too", async () => {
		await feedUp();
		const { id, serverId } = await server();
		// Held while the stream runs: it waits for a wake-up, not for a timer.
		const held = holdRcon(id, { live, recheckMs: 100, wait: 10 });
		await sleep(250);
		await stopLive();
		expect(liveFeedState()).toBe("stopped");
		// Nobody wakes this call any more. It finds the command by itself.
		const queued = Date.now();
		const command = await queueRconCommand({ command: "status", serverId });
		const answer = await held;
		expect(answer.items.map((item) => item.id)).toEqual([String(command._id)]);
		expect(Date.now() - queued).toBeLessThan(2000);
	});
});

describe("when the connection drops during the claim", () => {
	test("the next call gets the command as staff typed it, password included", async () => {
		const { id, serverId } = await server();
		const lines = ["sv_password winter-cup", "status"];
		for (const command of lines) {
			// biome-ignore lint/performance/noAwaitInLoops: queued in this order
			await queueRconCommand({ command, serverId });
		}
		// There when the claim starts, gone when it is done.
		let looks = 0;
		const signal = {
			get aborted() {
				looks += 1;
				return looks > 1;
			},
		} as AbortSignal;
		expect(await holdRcon(id, { live, signal, wait: 0 })).toEqual({
			items: [],
			wait: 0,
		});
		const next = await holdRcon(id, { live, wait: 0 });
		expect(next.items.map((item) => item.command)).toEqual(lines);
	});
});

describe("when the process shuts down", () => {
	test("a held call answers at once, and claims what was queued for it meanwhile", async () => {
		await feedUp();
		const { id, serverId } = await server();
		const empty = holdRcon(id, { live, wait: 20 });
		await callHeld();
		const started = Date.now();
		expect(beginDrain()).toBeGreaterThanOrEqual(1);
		expect(await empty).toEqual({ items: [], wait: 20 });
		expect(Date.now() - started).toBeLessThan(2000);

		// Not held any more, but still answered in full.
		const command = await queueRconCommand({ command: "status", serverId });
		const answer = await holdRcon(id, { live, wait: 20 });
		expect(answer.items.map((item) => item.id)).toEqual([String(command._id)]);
		expect(Date.now() - started).toBeLessThan(4000);
	});
});

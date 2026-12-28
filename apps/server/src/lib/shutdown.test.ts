// Graceful shutdown against a real Bun server: an in-flight request still
// gets its response, jobs and background workers are stopped, readiness flips to draining, and the
// process exits 0 (deadline forces the rest).
import { afterEach, expect, test } from "bun:test";
import { serve, sleep, sleepSync } from "bun";

import { isDraining, lastAnswer, resetDrain } from "./drain";
import { readiness, resetHealth } from "./health";
import { createShutdown } from "./shutdown";

afterEach(() => {
	resetHealth();
	resetDrain();
});

const slowServer = (delayMs: number) =>
	serve({
		async fetch() {
			await sleep(delayMs);
			return new Response("done");
		},
		port: 0,
	});

/** Long enough for the requests of a test, short enough to wait for. */
const lingerMs = 100;

test("SIGTERM during a slow request: the request completes, then exit 0", async () => {
	const server = slowServer(400);
	const steps: string[] = [];
	let exitCode: number | null = null;
	const shutdown = createShutdown(
		{
			disconnect: () => {
				steps.push("disconnect");
				return Promise.resolve();
			},
			exit: (code) => {
				exitCode = code;
			},
			server,
			stopBackground: () => {
				steps.push("stopBackground");
				return Promise.resolve();
			},
			stopJobs: ({ graceMs }) => {
				steps.push(`stopJobs:${graceMs > 0}`);
				return Promise.resolve();
			},
		},
		{ lingerMs }
	);

	const inFlight = fetch(server.url);
	await sleep(50);
	const done = shutdown("SIGTERM");
	// A repeated signal does not start a second shutdown.
	expect(shutdown("SIGTERM")).toBe(done);
	// Requests that hold their answer open (game long-polls) are told at once.
	expect(isDraining()).toBe(true);
	// Not ready once it stops taking requests.
	// biome-ignore lint/performance/noAwaitInLoops: waiting for one state
	while ((await readiness()).reason !== "draining") {
		await sleep(5);
	}

	const response = await inFlight;
	expect(response.status).toBe(200);
	expect(await response.text()).toBe("done");
	await done;
	// Jobs and the game rev watcher stop before the database disconnects.
	expect(steps).toEqual(["stopJobs:true", "stopBackground", "disconnect"]);
	expect(exitCode as number | null).toBe(0);
	// The listener is closed.
	expect(fetch(server.url)).rejects.toThrow();
});

test("requests queued up behind a busy moment at the signal are answered, not reset", async () => {
	const server = serve({ fetch: () => new Response("done"), port: 0 });
	let exitCode: number | null = null;
	const shutdown = createShutdown(
		{
			disconnect: () => Promise.resolve(),
			exit: (code) => {
				exitCode = code;
			},
			server,
			stopJobs: () => Promise.resolve(),
		},
		{ lingerMs: 0 }
	);
	const burst = Array.from({ length: 12 }, async () => {
		const response = await fetch(server.url);
		return response.text();
	});
	sleepSync(80);
	const done = shutdown("SIGTERM");
	expect(await Promise.all(burst)).toEqual(new Array(12).fill("done"));
	await done;
	expect(exitCode as number | null).toBe(0);
});

test("after the signal it still answers, and each answer gives its connection up", async () => {
	const server = serve({
		fetch: () => lastAnswer(new Response("done")),
		port: 0,
	});
	const shutdown = createShutdown(
		{
			disconnect: () => Promise.resolve(),
			exit: () => undefined,
			server,
			stopJobs: () => Promise.resolve(),
		},
		{ lingerMs }
	);
	const before = await fetch(server.url);
	expect(before.headers.get("connection")).not.toBe("close");
	await before.text();
	const done = shutdown("SIGTERM");
	const after = await fetch(server.url);
	expect(after.status).toBe(200);
	expect(after.headers.get("connection")).toBe("close");
	expect(await after.text()).toBe("done");
	await done;
	expect(fetch(server.url)).rejects.toThrow();
});

test("an event stream never gives its connection back", () => {
	const headers = { "Content-Type": "text/event-stream; charset=utf-8" };
	const stream = lastAnswer(new Response("", { headers }));
	expect(stream.headers.get("connection")).toBe("close");
});

test("posts to Discord under way are waited for before the database goes", async () => {
	const steps: string[] = [];
	const shutdown = createShutdown(
		{
			disconnect: () => {
				steps.push("disconnect");
				return Promise.resolve();
			},
			exit: () => {
				steps.push("exit");
			},
			finishPosts: async () => {
				steps.push("posting");
				await sleep(50);
				steps.push("posted");
			},
			server: slowServer(0),
			stopJobs: () => {
				steps.push("stopJobs");
				return Promise.resolve();
			},
		},
		{ lingerMs }
	);
	await shutdown("SIGTERM");
	expect(steps).toEqual([
		"stopJobs",
		"posting",
		"posted",
		"disconnect",
		"exit",
	]);
});

test("a post to Discord that hangs holds the exit up to the deadline at most", async () => {
	let exitCode: number | null = null;
	const shutdown = createShutdown(
		{
			disconnect: () => Promise.resolve(),
			exit: (code) => {
				exitCode = code;
			},
			finishPosts: () => new Promise<void>(() => undefined),
			server: slowServer(0),
			stopJobs: () => Promise.resolve(),
		},
		{ deadlineMs: 300 }
	);
	const started = Date.now();
	await shutdown("SIGTERM");
	expect(Date.now() - started).toBeLessThan(2000);
	expect(exitCode as number | null).toBe(0);
});

test("the deadline force-closes connections that do not finish", async () => {
	const server = slowServer(5000);
	let exitCode: number | null = null;
	const shutdown = createShutdown(
		{
			disconnect: () => Promise.resolve(),
			exit: (code) => {
				exitCode = code;
			},
			server,
			stopJobs: () => Promise.resolve(),
		},
		{ deadlineMs: 300 }
	);
	const inFlight = fetch(server.url).catch(() => null);
	await sleep(50);
	const started = Date.now();
	await shutdown("SIGTERM");
	expect(Date.now() - started).toBeLessThan(2000);
	expect(exitCode as number | null).toBe(0);
	await inFlight;
});

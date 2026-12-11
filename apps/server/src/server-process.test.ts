// The real entry point (src/index.ts) in a child process: idle keep-alive
// sockets outlive Bun's 10 s default (the Next `/api` proxy reuses them —
// a closed one was a random ECONNRESET → 500), /readyz turns ready after
// startup, and SIGTERM exits cleanly.
import { afterAll, beforeAll, expect, test } from "bun:test";
import type { AddressInfo } from "node:net";
import { createServer } from "node:net";
import { connect, sleep, spawn } from "bun";
import { MongoClient } from "mongodb";

import { testDatabaseUrl } from "./testing/db";

/**
 * A port the OS hands out as free right now. A random pick in 40000-49999
 * lies in Linux's ephemeral range, where an outgoing socket of another job
 * can hold it: the child then failed with EADDRINUSE (build-1 hc3).
 */
async function freePort(): Promise<number> {
	const probe = createServer();
	await new Promise<void>((resolve, reject) => {
		probe.once("error", reject);
		probe.listen(0, "127.0.0.1", resolve);
	});
	const { port } = probe.address() as AddressInfo;
	await new Promise<void>((resolve) => probe.close(() => resolve()));
	return port;
}

const DB_URL = testDatabaseUrl("server_process");
const PORT = await freePort();
const BASE = `http://127.0.0.1:${PORT}`;

let child: ReturnType<typeof spawn> | null = null;
/** The child's last output, for the failure message. */
let output = "";

/**
 * Reads a pipe of the child to its end. An unread pipe fills up (64 KiB on
 * Linux) and the child then blocks on its next log line, before it is ready.
 */
async function drain(stream: ReadableStream<Uint8Array>) {
	const decoder = new TextDecoder();
	for await (const chunk of stream) {
		output = (output + decoder.decode(chunk, { stream: true })).slice(-4000);
	}
}

async function dropDb() {
	const client = await MongoClient.connect(DB_URL);
	await client.db().dropDatabase();
	await client.close();
}

async function waitForReady(timeoutMs: number) {
	const until = Date.now() + timeoutMs;
	while (Date.now() < until) {
		try {
			// biome-ignore lint/performance/noAwaitInLoops: polling
			const res = await fetch(`${BASE}/readyz`);
			if (res.status === 200) {
				return;
			}
		} catch {
			// not listening yet
		}
		await sleep(250);
	}
	throw new Error(
		`server did not become ready (exit ${child?.exitCode ?? "none"}):
${output}`
	);
}

/** One raw HTTP/1.1 keep-alive connection; resolves each complete response head. */
async function openKeepAlive() {
	let buffer = "";
	let closed = false;
	let waiter: (() => void) | null = null;
	const socket = await connect({
		hostname: "127.0.0.1",
		port: PORT,
		socket: {
			close() {
				closed = true;
				waiter?.();
			},
			data(_socket, chunk) {
				buffer += new TextDecoder().decode(chunk);
				waiter?.();
			},
		},
	});
	const request = async (path: string) => {
		buffer = "";
		socket.write(
			`GET ${path} HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: keep-alive\r\n\r\n`
		);
		const until = Date.now() + 5000;
		while (!(closed || buffer.includes("\r\n\r\n")) && Date.now() < until) {
			// biome-ignore lint/performance/noAwaitInLoops: wait for the next chunk
			// biome-ignore lint/suspicious/noLoopFunc: the data handler must wake the current wait; each wait is awaited before the next
			await new Promise<void>((resolve) => {
				waiter = resolve;
				setTimeout(resolve, 100);
			});
		}
		return closed && !buffer ? null : buffer.split("\r\n")[0];
	};
	return { isClosed: () => closed, request, socket };
}

beforeAll(async () => {
	await dropDb();
	const proc = spawn(["bun", "src/index.ts"], {
		cwd: `${import.meta.dir}/..`,
		env: {
			...process.env,
			DATABASE_URL: DB_URL,
			JOBS_ENABLED: "false",
			NODE_ENV: "test",
			PORT: String(PORT),
		},
		stderr: "pipe",
		stdout: "pipe",
	});
	child = proc;
	drain(proc.stdout).catch(() => undefined);
	drain(proc.stderr).catch(() => undefined);
	await waitForReady(90_000);
}, 120_000);

afterAll(async () => {
	if (child && child.exitCode === null) {
		child.kill("SIGKILL");
	}
	await dropDb();
});

test("an idle keep-alive socket is still usable after Bun's old 10 s idle timeout", async () => {
	const conn = await openKeepAlive();
	expect(await conn.request("/livez")).toBe("HTTP/1.1 200 OK");
	await sleep(11_500);
	expect(conn.isClosed()).toBe(false);
	expect(await conn.request("/livez")).toBe("HTTP/1.1 200 OK");
	conn.socket.end();
}, 30_000);

// Windows has no SIGTERM: kill() ends the process at once (exit 143), nothing drains.
// The server runs on Linux, where this test does run.
test.skipIf(process.platform === "win32")(
	"SIGTERM drains and exits with code 0",
	async () => {
		expect(child).not.toBeNull();
		child?.kill("SIGTERM");
		const code = await Promise.race([
			child?.exited,
			sleep(30_000).then(() => "timeout"),
		]);
		expect(code).toBe(0);
	},
	40_000
);

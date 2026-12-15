/// <reference types="bun" />
/**
 * The downloads reads through Next's real patched fetch (next 16.4.6) in a
 * request render, against a local file server: no data cache, a file that
 * turns 404 is gone at the next window, and the deadline and the byte cap
 * end the real connection. The first test is the control: it shows the
 * harness does reach Next's data cache when a read asks for it.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { file as bunFile, sleep } from "bun";

import { LAUNCHER_FEED_REVALIDATE_SECONDS } from "./downloads-fetch";
import {
	APPIMAGE,
	feed,
	ORIGIN,
	SHA_APPIMAGE,
	SHA_EXE,
	WINDOWS,
	withoutSha256,
} from "./feed-fixtures";
import {
	LAUNCHER_FEED_MAX_BYTES,
	type LauncherLoad,
	launcherReleaseReader,
	loadLauncherRelease,
} from "./load";
import {
	type BodyWatch,
	downloadsServer,
	endlessBody,
	inRequestRender,
	nextFetch,
	recordingCache,
	stalledBody,
} from "./next-fetch-harness";
import { SIDECAR_MAX_BYTES } from "./sidecar";

const FEED_PATH = "/launcher/latest.json";
const NAME = "Titan Desktop_0.1.0_amd64.AppImage";
const SIDECAR_PATH = `${new URL(APPIMAGE.url).pathname}.sha256`;
const WINDOW_MS = LAUNCHER_FEED_REVALIDATE_SECONDS * 1000;
/** A deadline short enough for a test, long enough for a local server. */
const DEADLINE_MS = 400;
/** Socket buffer ceiling where /proc is missing (macOS, Windows). */
const BUFFER_FALLBACK = 4 * 1024 * 1024;
const WHITESPACE = /\s+/;

/**
 * Bytes the kernel may hold for one loopback connection: the send ceiling
 * plus the receive ceiling (last field of tcp_wmem and tcp_rmem). Hosts tune
 * these, so the byte cap check reads them instead of guessing.
 */
async function socketBuffers(): Promise<number> {
	const ceiling = async (path: string): Promise<number> => {
		try {
			const last = (await bunFile(path).text()).trim().split(WHITESPACE).at(-1);
			const value = Number(last);
			return value > 0 ? value : BUFFER_FALLBACK;
		} catch {
			return BUFFER_FALLBACK;
		}
	};
	const send = await ceiling("/proc/sys/net/ipv4/tcp_wmem");
	const receive = await ceiling("/proc/sys/net/ipv4/tcp_rmem");
	return send + receive;
}

let server: ReturnType<typeof downloadsServer>;

beforeEach(() => {
	server = downloadsServer();
	for (const entry of [APPIMAGE, WINDOWS]) {
		server.installers.add(new URL(entry.url).pathname);
	}
});

afterEach(() => {
	server.stop();
});

const local = (entry: { url: string }) => ({
	...entry,
	url: entry.url.replace(ORIGIN, server.origin),
});

/** The feed of the tests: Windows with its hash, the AppImage via its sidecar. */
const feedJson = () =>
	JSON.stringify(
		feed({
			"linux-x86_64": withoutSha256(local(APPIMAGE)),
			"windows-x86_64": local(WINDOWS),
		})
	);

const answer =
	(body: BodyInit, type = "application/json") =>
	() =>
		new Response(body, { headers: { "content-type": type } });

const SIDECAR_LINE = `${SHA_APPIMAGE}  ${NAME}\n`;

const shown = (release: LauncherLoad["release"]) =>
	release?.builds.map((b) => `${b.kind} ${b.sha256}`) ?? null;

/** Fails when `promise` has not settled within `ms`. */
const within = (promise: Promise<void> | undefined, ms: number) =>
	Promise.race([
		promise ?? Promise.reject(new Error("no such request")),
		sleep(ms).then(() => {
			throw new Error(`not within ${ms} ms`);
		}),
	]);

describe("downloads reads through Next's patched fetch", () => {
	test("control: a `next.revalidate` read gets the stale cached 200 while the file is 404", async () => {
		const old = '{"version":"0.0.9"}';
		const url = `${server.origin}${FEED_PATH}`;
		const { cache, calls } = recordingCache({ body: old, url });
		const { result, workStore } = await inRequestRender(
			"/servers",
			cache,
			async () => {
				const response = await nextFetch(url, {
					next: { revalidate: LAUNCHER_FEED_REVALIDATE_SECONDS },
					redirect: "error",
					signal: AbortSignal.timeout(3000),
				} as RequestInit);
				return { status: response.status, text: await response.text() };
			}
		);
		expect(result).toEqual({ status: 200, text: old });
		await Promise.all(Object.values(workStore.pendingRevalidates));
		// Refreshed in the background (the server answered 404), never stored.
		expect(server.hits).toEqual([FEED_PATH]);
		expect(calls.map((call) => call.split(" ")[0])).toEqual([
			"key",
			"lock",
			"get",
		]);
	});

	test.each(["/servers", "/downloads"])(
		"%s: no data cache; a sidecar, then the feed, turning 404 is gone at the next window",
		async (route) => {
			server.routes.set(FEED_PATH, answer(feedJson()));
			server.routes.set(SIDECAR_PATH, answer(SIDECAR_LINE, "text/plain"));
			const { cache, calls } = recordingCache();
			let clock = 0;
			const read = launcherReleaseReader({
				base: server.origin,
				fetcher: nextFetch,
				now: () => clock,
				warn: () => undefined,
			});
			const render = async () =>
				shown((await inRequestRender(route, cache, read)).result);
			const both = [`appimage ${SHA_APPIMAGE}`, `exe ${SHA_EXE}`];

			expect(await render()).toEqual(both);
			clock = WINDOW_MS - 1;
			expect(await render()).toEqual(both);
			expect(server.hits).toEqual([FEED_PATH, SIDECAR_PATH]);

			server.routes.delete(SIDECAR_PATH);
			clock = WINDOW_MS;
			expect(await render()).toEqual([`exe ${SHA_EXE}`]);

			server.routes.delete(FEED_PATH);
			clock = 2 * WINDOW_MS;
			expect(await render()).toBeNull();

			expect(server.hits).toEqual([
				FEED_PATH,
				SIDECAR_PATH,
				FEED_PATH,
				SIDECAR_PATH,
				FEED_PATH,
			]);
			expect(calls).toEqual([]);
		}
	);

	test("an installer the feed lists but the origin does not have is not offered", async () => {
		server.routes.set(FEED_PATH, answer(feedJson()));
		server.routes.set(SIDECAR_PATH, answer(SIDECAR_LINE, "text/plain"));
		server.installers.delete(new URL(APPIMAGE.url).pathname);
		const { cache, calls } = recordingCache();
		const { result } = await inRequestRender("/downloads", cache, () =>
			loadLauncherRelease(server.origin, nextFetch, DEADLINE_MS)
		);
		expect(shown(result.release)).toEqual([`exe ${SHA_EXE}`]);
		expect(result.problems).toMatchObject([
			{ reason: "missing", source: "installer" },
		]);
		expect(server.heads.toSorted()).toEqual(
			[APPIMAGE, WINDOWS].map((entry) => new URL(entry.url).pathname).toSorted()
		);
		expect(calls).toEqual([]);
	});
});

/** Serves `watch` on the feed (`file` feed) or on the AppImage sidecar. */
function serveBody(
	file: "feed" | "sidecar",
	watch: { body: ReadableStream<Uint8Array> }
) {
	if (file === "feed") {
		server.routes.set(FEED_PATH, answer(watch.body));
		return FEED_PATH;
	}
	server.routes.set(FEED_PATH, answer(feedJson()));
	server.routes.set(SIDECAR_PATH, answer(watch.body, "text/plain"));
	return SIDECAR_PATH;
}

async function loadTimed() {
	const { cache, calls } = recordingCache();
	const started = performance.now();
	const { result } = await inRequestRender("/servers", cache, () =>
		loadLauncherRelease(server.origin, nextFetch, DEADLINE_MS)
	);
	return { calls, elapsed: performance.now() - started, load: result };
}

/** Feed failed: no promo. Sidecar failed: Windows alone. */
const expectDropped = (
	file: "feed" | "sidecar",
	load: LauncherLoad,
	reason: string
) => {
	expect(shown(load.release)).toEqual(
		file === "feed" ? null : [`exe ${SHA_EXE}`]
	);
	expect(load.problems).toMatchObject([{ reason, source: file }]);
};

async function expectClosed(path: string, watch: BodyWatch) {
	await within(server.closed.get(path), 2000);
	await within(watch.cancelled, 2000);
}

describe("deadline and byte cap on the real connection", () => {
	test.each(["feed", "sidecar"] as const)(
		"a %s whose body stalls: the deadline ends the load and closes the connection",
		async (file) => {
			const watch = stalledBody(file === "feed" ? '{"version":' : "0123");
			const path = serveBody(file, watch);
			const { calls, elapsed, load } = await loadTimed();
			expectDropped(file, load, "timeout");
			expect(elapsed).toBeLessThan(DEADLINE_MS + 1000);
			await expectClosed(path, watch);
			expect(calls).toEqual([]);
		}
	);

	test.each([
		["feed", LAUNCHER_FEED_MAX_BYTES],
		["sidecar", SIDECAR_MAX_BYTES],
	] as const)(
		"a %s whose body never ends: the cap stops reading and closes the connection",
		async (file, cap) => {
			const watch = endlessBody();
			const path = serveBody(file, watch);
			const { calls, elapsed, load } = await loadTimed();
			expectDropped(file, load, "oversize");
			expect(elapsed).toBeLessThan(DEADLINE_MS);
			await expectClosed(path, watch);
			// What the server handed over: the cap plus socket buffers, not a stream.
			expect(watch.sent()).toBeLessThan(cap + (await socketBuffers()));
			expect(calls).toEqual([]);
		}
	);
});

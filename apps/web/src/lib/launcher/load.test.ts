/// <reference types="bun" />

import { afterEach, describe, expect, mock, spyOn, test } from "bun:test";

import {
	LAUNCHER_FEED_REVALIDATE_SECONDS,
	LOG_DETAIL_MAX_CHARS,
} from "./downloads-fetch";
// biome-ignore lint/performance/noNamespaceImport: spyOn needs the module object to make parseLauncherFeed throw
import * as feedModule from "./feed";
import { LAUNCHER_FEED_MAX_BUILDS } from "./feed";
import {
	APPIMAGE,
	DEB,
	fakeFetch,
	feed,
	json,
	manyBuilds,
	ORIGIN,
	SHA_APPIMAGE,
	SHA_DEB,
	SHA_EXE,
	text,
	WINDOWS,
	withoutSha256,
} from "./feed-fixtures";
import type { LauncherLoad, LauncherProblem } from "./load";
import {
	LAUNCHER_FEED_MAX_BYTES,
	launcherReleaseReader,
	loadLauncherRelease,
} from "./load";

const FEED_URL = `${ORIGIN}/launcher/latest.json`;

/** The feed's problem, or "ok" when a release came back. */
const feedProblem = (load: LauncherLoad) =>
	load.release ? "ok" : load.problems.find((p) => p.source === "feed")?.reason;

afterEach(() => {
	mock.restore();
});

/** Makes the feed parser throw, as a bug in it would; returns the undo. */
const parserThrows = () =>
	spyOn(feedModule, "parseLauncherFeed").mockImplementation(() => {
		throw new TypeError(`bad ${FEED_URL}?key=1`);
	});

describe("loadLauncherRelease: an unexpected throw", () => {
	test("is no release, with the error's name and never its message", async () => {
		parserThrows();
		const { fetcher } = fakeFetch(() =>
			json(feed({ "windows-x86_64": WINDOWS }))
		);
		expect(await loadLauncherRelease(ORIGIN, fetcher)).toEqual({
			problems: [
				{ detail: "TypeError", reason: "error", source: "feed", url: FEED_URL },
			],
			release: null,
		});
	});

	test("a fetcher that answers with no Response", async () => {
		const { fetcher } = fakeFetch(() =>
			Promise.resolve(null as unknown as Response)
		);
		expect((await loadLauncherRelease(ORIGIN, fetcher)).problems).toEqual([
			{ detail: "TypeError", reason: "error", source: "feed", url: FEED_URL },
		]);
	});

	test("a thrown value that is not an Error: its type as the detail", async () => {
		spyOn(feedModule, "parseLauncherFeed").mockImplementation(() => {
			// biome-ignore lint/style/useThrowOnlyError: the case under test is a thrown string
			throw `bad ${FEED_URL}`;
		});
		const { fetcher } = fakeFetch(() =>
			json(feed({ "windows-x86_64": WINDOWS }))
		);
		expect((await loadLauncherRelease(ORIGIN, fetcher)).problems).toEqual([
			{ detail: "string", reason: "error", source: "feed", url: FEED_URL },
		]);
	});

	test("the reader answers null, logs it once and loads again at the next window", async () => {
		const parser = parserThrows();
		const { calls, fetcher } = fakeFetch(() =>
			json(feed({ "windows-x86_64": WINDOWS }))
		);
		let clock = 0;
		const warned: LauncherProblem[] = [];
		const read = launcherReleaseReader({
			base: ORIGIN,
			fetcher,
			now: () => clock,
			warn: (problem) => warned.push(problem),
		});
		expect(await read()).toBeNull();
		expect(await read()).toBeNull();
		expect(calls).toHaveLength(1);
		expect(warned.map((p) => `${p.source}.${p.reason}`)).toEqual([
			"feed.error",
		]);

		parser.mockRestore();
		clock = LAUNCHER_FEED_REVALIDATE_SECONDS * 1000;
		expect((await read())?.builds.map((b) => b.kind)).toEqual(["exe"]);
		expect(calls).toHaveLength(2);
	});
});

describe("loadLauncherRelease: the feed", () => {
	test("a valid feed with every hash: one fetch, the builds, no problem", async () => {
		const { calls, fetcher } = fakeFetch(() =>
			json(
				feed({
					"linux-x86_64": APPIMAGE,
					"linux-x86_64-deb": DEB,
					"windows-x86_64": WINDOWS,
				})
			)
		);
		const load = await loadLauncherRelease(`${ORIGIN}/`, fetcher);
		expect(calls).toHaveLength(1);
		expect(calls[0]?.url).toBe(FEED_URL);
		expect(calls[0]?.init).toMatchObject({
			cache: "no-store",
			headers: { accept: "application/json" },
			redirect: "error",
		});
		expect(calls[0]?.init).not.toHaveProperty("next");
		expect(calls[0]?.init.signal).toBeInstanceOf(AbortSignal);
		expect(load.problems).toEqual([]);
		expect(load.release?.version).toBe("0.1.0");
		expect(load.release?.builds.map((b) => b.sha256)).toEqual([
			SHA_APPIMAGE,
			SHA_DEB,
			SHA_EXE,
		]);
	});

	test.each([404, 410])("missing: %i hides the promo", async (status) => {
		const { fetcher } = fakeFetch(() => text("Not Found", status));
		expect(await loadLauncherRelease(ORIGIN, fetcher)).toEqual({
			problems: [
				{
					detail: `HTTP ${status}`,
					reason: "missing",
					source: "feed",
					url: FEED_URL,
				},
			],
			release: null,
		});
	});

	test.each([
		["another error status", () => text("busy", 503), "http"],
		[
			"a 2xx that is not 200",
			() => Promise.resolve(new Response(null, { status: 204 })),
			"http",
		],
		["a redirect answer", () => text("", 302), "redirect"],
		[
			"a body that is not JSON",
			() => text("<html>not a feed</html>"),
			"invalid",
		],
		[
			"a body that is not UTF-8",
			() => Promise.resolve(new Response(new Uint8Array([0xff, 0xfe]))),
			"invalid",
		],
		[
			"a body over the cap",
			() => text(" ".repeat(LAUNCHER_FEED_MAX_BYTES + 1)),
			"oversize",
		],
	])("%s: no promo", async (_label, respond, reason) => {
		const { fetcher } = fakeFetch(respond);
		expect(feedProblem(await loadLauncherRelease(ORIGIN, fetcher))).toBe(
			reason
		);
	});

	test("network error and timeout; the log detail never holds the URL", async () => {
		const refused = fakeFetch(() =>
			Promise.reject(
				Object.assign(
					new TypeError(`ECONNREFUSED: Unable to connect to ${FEED_URL}?x=1`),
					{ code: "ECONNREFUSED" }
				)
			)
		);
		expect(
			(await loadLauncherRelease(ORIGIN, refused.fetcher)).problems
		).toEqual([
			{
				detail: "ECONNREFUSED",
				reason: "network",
				source: "feed",
				url: FEED_URL,
			},
		]);
		const slow = fakeFetch(() =>
			Promise.reject(new DOMException("timed out", "TimeoutError"))
		);
		expect(feedProblem(await loadLauncherRelease(ORIGIN, slow.fetcher))).toBe(
			"timeout"
		);
	});

	test("an invalid feed's detail (it quotes the feed's keys) is cut to LOG_DETAIL_MAX_CHARS", async () => {
		const key = `windows-x86_64-${"a".repeat(5000)}`;
		const { fetcher } = fakeFetch(() =>
			json(feed({ [key]: { url: "not a url" } }))
		);
		const [problem] = (await loadLauncherRelease(ORIGIN, fetcher)).problems;
		expect(problem?.reason).toBe("invalid");
		expect(problem?.detail.startsWith("platforms.windows-x86_64-aaa")).toBe(
			true
		);
		expect(Array.from(problem?.detail ?? "")).toHaveLength(
			LOG_DETAIL_MAX_CHARS
		);
		expect(problem?.detail.endsWith("…")).toBe(true);
	});

	test("a sidecar problem's detail is cut too", async () => {
		const { fetcher } = fakeFetch((url) =>
			url === FEED_URL
				? json(feed({ "linux-x86_64": withoutSha256(APPIMAGE) }))
				: Promise.reject(
						Object.assign(new TypeError("refused"), {
							code: `E${"X".repeat(500)}`,
						})
					)
		);
		const { problems } = await loadLauncherRelease(ORIGIN, fetcher);
		expect(
			problems.map((p) => [p.source, Array.from(p.detail).length])
		).toEqual([
			["feed", "no installer with a SHA-256".length],
			["sidecar", LOG_DETAIL_MAX_CHARS],
		]);
	});

	test("a downloads origin that is not a URL never fetches", async () => {
		const { calls, fetcher } = fakeFetch(() => json(feed({})));
		expect(feedProblem(await loadLauncherRelease("not a url", fetcher))).toBe(
			"invalid"
		);
		expect(calls).toHaveLength(0);
	});

	test("a feed over LAUNCHER_FEED_MAX_BUILDS files: invalid, not one sidecar fetch", async () => {
		const { calls, fetcher } = fakeFetch((url) =>
			url === FEED_URL
				? json(feed(manyBuilds(LAUNCHER_FEED_MAX_BUILDS + 1)))
				: text(SHA_EXE)
		);
		const load = await loadLauncherRelease(ORIGIN, fetcher);
		expect(feedProblem(load)).toBe("invalid");
		expect(calls.map((c) => c.url)).toEqual([FEED_URL]);
	});

	test("every sidecar failed: no promo, the feed says empty", async () => {
		const { fetcher } = fakeFetch((url) =>
			url === FEED_URL
				? json(feed({ "linux-x86_64": withoutSha256(APPIMAGE) }))
				: text("Not Found", 404)
		);
		const load = await loadLauncherRelease(ORIGIN, fetcher);
		expect(load.release).toBeNull();
		expect(load.problems.map((p) => `${p.source}.${p.reason}`)).toEqual([
			"feed.empty",
			"sidecar.missing",
		]);
	});
});

describe("launcherReleaseReader: the 300 s cache and the log", () => {
	test("one fetch of the feed and its sidecars per window; one warn per kind", async () => {
		let sidecarStatus = 404;
		const { calls, fetcher } = fakeFetch((url) =>
			url === FEED_URL
				? json(
						feed({
							"linux-x86_64": withoutSha256(APPIMAGE),
							"windows-x86_64": WINDOWS,
						})
					)
				: text("nope", sidecarStatus)
		);
		let clock = 0;
		const warned: LauncherProblem[] = [];
		const read = launcherReleaseReader({
			base: ORIGIN,
			fetcher,
			now: () => clock,
			warn: (problem) => warned.push(problem),
		});

		const first = await read();
		expect(first?.builds.map((b) => b.os)).toEqual(["windows"]);
		expect(calls).toHaveLength(2);

		clock = LAUNCHER_FEED_REVALIDATE_SECONDS * 1000 - 1;
		expect(await read()).toBe(first);
		expect(calls).toHaveLength(2);

		clock = LAUNCHER_FEED_REVALIDATE_SECONDS * 1000;
		await read();
		expect(calls).toHaveLength(4);

		sidecarStatus = 500;
		clock = LAUNCHER_FEED_REVALIDATE_SECONDS * 2000;
		await read();
		expect(calls).toHaveLength(6);

		expect(warned).toEqual([
			{
				detail: "HTTP 404",
				reason: "missing",
				source: "sidecar",
				url: `${APPIMAGE.url}.sha256`,
			},
			{
				detail: "HTTP 500",
				reason: "http",
				source: "sidecar",
				url: `${APPIMAGE.url}.sha256`,
			},
		]);
	});
});

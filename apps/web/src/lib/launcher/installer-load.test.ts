/// <reference types="bun" />
/**
 * The two gates of the promo on the release itself: a feed with no Windows
 * installer is no release, and an installer file the downloads origin does
 * not answer for is never offered (checkInstaller), with the feed's
 * deadline and no redirects.
 */

import { describe, expect, test } from "bun:test";

import {
	APPIMAGE,
	DEB,
	type FetchCall,
	fakeFetch,
	feed,
	json,
	ORIGIN,
	SHA_EXE,
	SIG,
	text,
	WINDOWS,
} from "./feed-fixtures";
import { INSTALLER_PROBE_RANGE } from "./installer";
import { type LauncherLoad, loadLauncherRelease } from "./load";

const FEED_URL = `${ORIGIN}/launcher/latest.json`;
const DMG = {
	sha256: SHA_EXE,
	signature: SIG,
	url: `${ORIGIN}/launcher/releases/0.1.0/Titan%20Desktop_0.1.0_x64.dmg`,
};

type Answer = (url: string, init: FetchCall["init"]) => Promise<Response>;

/** Loads `platforms`, answering each installer HEAD with `head`. */
async function loadWith(
	platforms: Record<string, unknown>,
	head?: Answer,
	get: Answer = () => text("Not Found", 404)
) {
	const fake = fakeFetch(
		(url, init) => (url === FEED_URL ? json(feed(platforms)) : get(url, init)),
		head
	);
	const load = await loadLauncherRelease(ORIGIN, fake.fetcher);
	return { ...fake, load };
}

const problemKinds = (load: LauncherLoad) =>
	load.problems.map((p) => `${p.source}.${p.reason}`);

const status = (code: number) => () =>
	Promise.resolve(new Response(null, { status: code }));

/** HEAD answers `code` for the Windows installer, 200 for every other. */
const windowsAnswers = (code: number) => (url: string) =>
	status(url === WINDOWS.url ? code : 200)();

describe("the Windows gate", () => {
	test("a macOS-only feed: no release, and no installer or sidecar request", async () => {
		const { calls, heads, load } = await loadWith({ "darwin-x86_64": DMG });
		expect(load.release).toBeNull();
		expect(problemKinds(load)).toEqual(["feed.no-windows"]);
		expect(calls.map((c) => c.url)).toEqual([FEED_URL]);
		expect(heads).toEqual([]);
	});

	test("a Linux-only feed: no release", async () => {
		const { load } = await loadWith({
			"linux-x86_64": APPIMAGE,
			"linux-x86_64-deb": DEB,
		});
		expect(load.release).toBeNull();
		expect(problemKinds(load)).toEqual(["feed.no-windows"]);
	});

	test("Windows with the others: every build is offered", async () => {
		const { load } = await loadWith({
			"darwin-x86_64": DMG,
			"linux-x86_64": APPIMAGE,
			"windows-x86_64": WINDOWS,
		});
		expect(load.problems).toEqual([]);
		expect(load.release?.builds.map((b) => b.os).toSorted()).toEqual([
			"darwin",
			"linux",
			"windows",
		]);
	});
});

describe("the installer check", () => {
	test("every listed installer gets one HEAD, with the feed's deadline and no redirects", async () => {
		const { calls, heads } = await loadWith({
			"linux-x86_64": APPIMAGE,
			"windows-x86_64": WINDOWS,
		});
		expect(heads.map((h) => h.url).toSorted()).toEqual(
			[APPIMAGE.url, WINDOWS.url].toSorted()
		);
		for (const head of heads) {
			expect(head.init.signal).toBe(calls[0]?.init.signal as AbortSignal);
			expect(head.init).toMatchObject({
				cache: "no-store",
				method: "HEAD",
				redirect: "error",
			});
			expect(head.init).not.toHaveProperty("next");
		}
	});

	test("the Windows installer answering 404: no release, logged as an installer problem", async () => {
		const { load } = await loadWith(
			{ "linux-x86_64": APPIMAGE, "windows-x86_64": WINDOWS },
			windowsAnswers(404)
		);
		expect(load.release).toBeNull();
		expect(problemKinds(load)).toEqual([
			"feed.no-windows",
			"installer.missing",
		]);
		expect(load.problems[1]?.url).toBe(
			`${ORIGIN}/launcher/releases/0.1.0/Titan%20Desktop_0.1.0_x64-setup.exe`
		);
	});

	test("the only installer answering 404: no release, the feed says empty", async () => {
		const { load } = await loadWith({ "windows-x86_64": WINDOWS }, status(404));
		expect(load.release).toBeNull();
		expect(problemKinds(load)).toEqual(["feed.empty", "installer.missing"]);
	});

	test("a Linux installer answering 404: that build alone is dropped", async () => {
		const { load } = await loadWith(
			{ "linux-x86_64": APPIMAGE, "windows-x86_64": WINDOWS },
			(url) => status(url === APPIMAGE.url ? 404 : 200)()
		);
		expect(load.release?.builds.map((b) => b.kind)).toEqual(["exe"]);
		expect(problemKinds(load)).toEqual(["installer.missing"]);
	});

	test.each<[string, Answer, string]>([
		["500", windowsAnswers(500), "http"],
		["a 302", windowsAnswers(302), "redirect"],
		[
			"a timeout",
			(url) =>
				url === WINDOWS.url
					? Promise.reject(new DOMException("timed out", "TimeoutError"))
					: status(200)(),
			"timeout",
		],
	])(
		"the Windows installer answering %s: no release",
		async (_label, head, reason) => {
			const { load } = await loadWith(
				{ "linux-x86_64": APPIMAGE, "windows-x86_64": WINDOWS },
				head
			);
			expect(load.release).toBeNull();
			expect(load.problems[1]).toMatchObject({ reason, source: "installer" });
		}
	);

	test("any 2xx to HEAD is an answer", async () => {
		const { load } = await loadWith({ "windows-x86_64": WINDOWS }, status(204));
		expect(load.release?.builds.map((b) => b.kind)).toEqual(["exe"]);
	});
});

describe("a host that refuses HEAD", () => {
	test.each([405, 501])(
		"HEAD %i, then a one-byte GET answering 206: offered, body dropped",
		async (code) => {
			let cancelled = false;
			const body = new ReadableStream<Uint8Array>({
				cancel: () => {
					cancelled = true;
				},
				start(controller) {
					controller.enqueue(new Uint8Array([0x4d]));
				},
			});
			const { calls, load } = await loadWith(
				{ "windows-x86_64": WINDOWS },
				status(code),
				() => Promise.resolve(new Response(body, { status: 206 }))
			);
			expect(load.release?.builds.map((b) => b.kind)).toEqual(["exe"]);
			const ranged = calls.find((c) => c.url === WINDOWS.url);
			expect(ranged?.init.headers).toEqual({
				accept: "*/*",
				range: INSTALLER_PROBE_RANGE,
			});
			expect(ranged?.init.redirect).toBe("error");
			expect(cancelled).toBe(true);
		}
	);

	test("HEAD 405, then the GET answering 404: no release", async () => {
		const { load } = await loadWith(
			{ "windows-x86_64": WINDOWS },
			status(405),
			() => text("Not Found", 404)
		);
		expect(load.release).toBeNull();
		expect(problemKinds(load)).toEqual(["feed.empty", "installer.missing"]);
	});
});

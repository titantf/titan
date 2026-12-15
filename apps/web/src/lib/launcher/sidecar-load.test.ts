/// <reference types="bun" />

import { afterEach, describe, expect, mock, spyOn, test } from "bun:test";

// biome-ignore lint/performance/noNamespaceImport: spyOn needs the module object to watch isReleaseFile
import * as feedModule from "./feed";
import {
	APPIMAGE,
	DEB,
	type FetchCall,
	fakeFetch,
	feed,
	json,
	ORIGIN,
	SHA_APPIMAGE,
	SHA_DEB,
	SHA_EXE,
	text,
	WINDOWS,
	withoutSha256,
} from "./feed-fixtures";
import { type LauncherLoad, loadLauncherRelease } from "./load";
import { SIDECAR_MAX_BYTES } from "./sidecar";

/** The sidecar path of the loader: a feed whose AppImage entry has no hash. */
const FEED_URL = `${ORIGIN}/launcher/latest.json`;
const SIDECAR = `${APPIMAGE.url}.sha256`;
const NAME = "Titan Desktop_0.1.0_amd64.AppImage";
const PLATFORMS = {
	"linux-x86_64": withoutSha256(APPIMAGE),
	"windows-x86_64": WINDOWS,
};

type Answer = (init: FetchCall["init"], url: string) => Promise<Response>;

/** Loads that feed, answering every other request with `answer`. */
async function loadWith(
	answer: Answer,
	platforms: Record<string, unknown> = PLATFORMS,
	timeoutMs?: number
) {
	const { calls, fetcher } = fakeFetch((url, init) =>
		url === FEED_URL ? json(feed(platforms)) : answer(init, url)
	);
	const load = await loadLauncherRelease(ORIGIN, fetcher, timeoutMs);
	return { calls, load };
}

/** "kind sha256" per build shown. */
const shown = (load: LauncherLoad) =>
	load.release?.builds.map((b) => `${b.kind} ${b.sha256}`) ?? [];

const stream = (bytes: number, headers?: HeadersInit) =>
	new Response(
		new ReadableStream({
			start(controller) {
				controller.enqueue(new TextEncoder().encode("a".repeat(bytes)));
				controller.close();
			},
		}),
		{ headers }
	);

afterEach(() => {
	mock.restore();
});

describe("sidecar: when it is read", () => {
	test("a sha256 in the feed: no sidecar fetch", async () => {
		const { calls, load } = await loadWith(() => text(SHA_DEB), {
			"linux-x86_64": APPIMAGE,
			"windows-x86_64": WINDOWS,
		});
		expect(calls.map((c) => c.url)).toEqual([FEED_URL]);
		expect(shown(load)).toEqual([`appimage ${SHA_APPIMAGE}`, `exe ${SHA_EXE}`]);
	});

	test("an invalid sha256 in the feed: dropped, no sidecar fetch", async () => {
		const { calls, load } = await loadWith(() => text(SHA_APPIMAGE), {
			"linux-x86_64": { ...APPIMAGE, sha256: "not-a-hash" },
			"windows-x86_64": WINDOWS,
		});
		expect(calls.map((c) => c.url)).toEqual([FEED_URL]);
		expect(shown(load)).toEqual([`exe ${SHA_EXE}`]);
	});

	test("the sidecar URL passes the release path check before the fetch", async () => {
		const check = spyOn(feedModule, "isReleaseFile");
		const sidecarChecked = () =>
			check.mock.calls.some(
				([url, origin, version]) =>
					url.href === SIDECAR && origin === ORIGIN && version === "0.1.0"
			);
		let checkedBeforeFetch = false;
		await loadWith(() => {
			checkedBeforeFetch = sidecarChecked();
			return text(SHA_APPIMAGE);
		});
		expect(checkedBeforeFetch).toBe(true);
	});

	test("a sidecar URL that fails the check is never fetched", async () => {
		const original = feedModule.isReleaseFile;
		spyOn(feedModule, "isReleaseFile").mockImplementation(
			(url, origin, version) =>
				!url.pathname.endsWith(".sha256") && original(url, origin, version)
		);
		const { calls, load } = await loadWith(() => text(SHA_APPIMAGE));
		expect(calls.map((c) => c.url)).toEqual([FEED_URL]);
		expect(load.problems).toMatchObject([{ reason: "path", url: SIDECAR }]);
	});

	test("all sidecars at once, with the feed's deadline and no redirects", async () => {
		let waiting: (() => void)[] = [];
		const { calls, load } = await loadWith(
			(_init, url) =>
				new Promise<Response>((resolve) => {
					const body = url === SIDECAR ? `${SHA_APPIMAGE}  ${NAME}\n` : SHA_DEB;
					waiting.push(() => resolve(new Response(body)));
					if (waiting.length === 2) {
						for (const go of waiting) {
							go();
						}
						waiting = [];
					}
				}),
			{
				"linux-x86_64": withoutSha256(APPIMAGE),
				"linux-x86_64-deb": withoutSha256(DEB),
				"windows-x86_64": WINDOWS,
			},
			500
		);
		expect(calls.map((c) => c.url)).toEqual([
			FEED_URL,
			SIDECAR,
			`${DEB.url}.sha256`,
		]);
		for (const call of calls.slice(1)) {
			expect(call.init.signal).toBe(calls[0]?.init.signal as AbortSignal);
			expect(call.init.redirect).toBe("error");
			expect(call.init.cache).toBe("no-store");
			expect(call.init).not.toHaveProperty("next");
		}
		expect(load.problems).toEqual([]);
		expect(shown(load)).toEqual([
			`appimage ${SHA_APPIMAGE}`,
			`deb ${SHA_DEB}`,
			`exe ${SHA_EXE}`,
		]);
	});
});

describe("sidecar: accepted bodies", () => {
	test.each([
		["a bare hash", SHA_APPIMAGE],
		["`hash  name`", `${SHA_APPIMAGE}  ${NAME}\n`],
		["`hash *name`", `${SHA_APPIMAGE} *${NAME}\n`],
		["uppercase hex, normalised", `${SHA_APPIMAGE.toUpperCase()}\n`],
		[
			"exactly the byte cap",
			`${" ".repeat(SIDECAR_MAX_BYTES - 65)}${SHA_APPIMAGE}\n`,
		],
	])("%s", async (_label, body) => {
		const { load } = await loadWith(() => text(body));
		expect(load.problems).toEqual([]);
		expect(shown(load)).toEqual([`appimage ${SHA_APPIMAGE}`, `exe ${SHA_EXE}`]);
	});
});

const redirectRefused = (error: Error) => () => Promise.reject(error);

describe("sidecar: every failure drops that platform only", () => {
	test.each<[string, Answer, string]>([
		["404", () => text("Not Found", 404), "missing"],
		["500", () => text("oops", 500), "http"],
		["a 2xx that is not 200", () => text(SHA_APPIMAGE, 203), "http"],
		["a 302 answer", () => text("", 302), "redirect"],
		[
			"a redirect refused by Bun",
			redirectRefused(
				Object.assign(new TypeError("UnexpectedRedirect fetching"), {
					code: "UnexpectedRedirect",
				})
			),
			"redirect",
		],
		[
			"a redirect refused by Node",
			redirectRefused(
				new TypeError("fetch failed", {
					cause: new Error("unexpected redirect"),
				})
			),
			"redirect",
		],
		[
			"a body over 1 KiB",
			() => text(`${" ".repeat(SIDECAR_MAX_BYTES - 63)}${SHA_APPIMAGE}`),
			"oversize",
		],
		[
			"a Content-Length over 1 KiB",
			() => Promise.resolve(stream(10, { "content-length": "5000" })),
			"oversize",
		],
		[
			"a body over 1 KiB under a small Content-Length",
			() =>
				Promise.resolve(
					stream(SIDECAR_MAX_BYTES + 1, { "content-length": "10" })
				),
			"oversize",
		],
		["two hashes", () => text(`${SHA_APPIMAGE}\n${SHA_DEB}\n`), "format"],
		[
			"another file's name",
			() => text(`${SHA_APPIMAGE}  Titan Desktop_0.1.0_amd64.deb\n`),
			"name",
		],
		["non-hex", () => text(`${SHA_APPIMAGE.slice(1)}z\n`), "format"],
		[
			"a timeout",
			() => Promise.reject(new DOMException("timed out", "TimeoutError")),
			"timeout",
		],
		[
			"a network error",
			() =>
				Promise.reject(
					new TypeError("fetch failed", {
						cause: Object.assign(new Error("connect"), {
							code: "ECONNREFUSED",
						}),
					})
				),
			"network",
		],
	])("%s", async (_label, answer, reason) => {
		const { load } = await loadWith(answer);
		expect(shown(load)).toEqual([`exe ${SHA_EXE}`]);
		expect(load.problems).toMatchObject([
			{ reason, source: "sidecar", url: SIDECAR },
		]);
	});

	test("the shared deadline runs out while the sidecar hangs", async () => {
		const { load } = await loadWith(
			(init) =>
				new Promise((_resolve, reject) => {
					init.signal?.addEventListener("abort", () =>
						reject(init.signal?.reason)
					);
				}),
			PLATFORMS,
			50
		);
		expect(shown(load)).toEqual([`exe ${SHA_EXE}`]);
		expect(load.problems).toMatchObject([{ reason: "timeout" }]);
	});
});

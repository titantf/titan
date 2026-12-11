/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { LAUNCHER_FEED_REVALIDATE_SECONDS } from "./downloads-fetch";
import type { ParsedFeed } from "./feed";
import {
	LAUNCHER_FEED_MAX_BUILDS,
	normaliseSha256,
	parseLauncherFeed,
} from "./feed";
import {
	APPIMAGE,
	DEB,
	FILES,
	feed,
	manyBuilds,
	ORIGIN,
	realPlatformSet,
	SHA_APPIMAGE,
	SHA_DEB,
	SHA_EXE,
	WINDOWS,
	withoutSha256,
} from "./feed-fixtures";
import { LAUNCHER_ARCHES } from "./platforms";

const failure = (result: ParsedFeed) => (result.ok ? "ok" : result.reason);

describe("parseLauncherFeed: builds", () => {
	test("one build per installer file, version without the v", () => {
		const result = parseLauncherFeed(
			feed({
				"linux-x86_64": APPIMAGE,
				"linux-x86_64-appimage": APPIMAGE,
				"linux-x86_64-deb": DEB,
				"windows-x86_64": WINDOWS,
				"windows-x86_64-nsis": WINDOWS,
			}),
			ORIGIN
		);
		expect(result).toEqual({
			ok: true,
			release: {
				builds: [
					{
						arch: "x86_64",
						kind: "appimage",
						os: "linux",
						sha256: SHA_APPIMAGE,
						size: 92_400_000,
						url: APPIMAGE.url,
					},
					{
						arch: "x86_64",
						kind: "deb",
						os: "linux",
						sha256: SHA_DEB,
						size: null,
						url: DEB.url,
					},
					{
						arch: "x86_64",
						kind: "exe",
						os: "windows",
						sha256: SHA_EXE,
						size: 8_830_000,
						url: WINDOWS.url,
					},
				],
				pubDate: "2026-12-07T02:00:00Z",
				version: "0.1.0",
			},
		});
	});
});

describe("parseLauncherFeed: at most LAUNCHER_FEED_MAX_BUILDS files", () => {
	test("the whole real platform set (24 installers) passes, under the cap", () => {
		const result = parseLauncherFeed(
			feed(realPlatformSet(LAUNCHER_ARCHES)),
			ORIGIN
		);
		expect(result.ok && result.release.builds.length).toBe(24);
		expect(24).toBeLessThanOrEqual(LAUNCHER_FEED_MAX_BUILDS);
	});

	test("exactly the cap passes", () => {
		const result = parseLauncherFeed(
			feed(manyBuilds(LAUNCHER_FEED_MAX_BUILDS)),
			ORIGIN
		);
		expect(result.ok && result.release.builds.length).toBe(
			LAUNCHER_FEED_MAX_BUILDS
		);
	});

	test("one file over the cap: the whole feed is invalid", () => {
		expect(
			parseLauncherFeed(feed(manyBuilds(LAUNCHER_FEED_MAX_BUILDS + 1)), ORIGIN)
		).toEqual({
			detail: `${LAUNCHER_FEED_MAX_BUILDS + 1} builds, over ${LAUNCHER_FEED_MAX_BUILDS}`,
			ok: false,
			reason: "invalid",
		});
	});

	test("keys that name one file count once", () => {
		const platforms = manyBuilds(LAUNCHER_FEED_MAX_BUILDS);
		platforms["windows-x86_64"] = platforms["windows-x86_64-a"];
		expect(failure(parseLauncherFeed(feed(platforms), ORIGIN))).toBe("ok");
	});
});

describe("parseLauncherFeed: shape", () => {
	const valid = feed({ "windows-x86_64": WINDOWS });

	test("the valid feed passes", () => {
		expect(parseLauncherFeed(valid, ORIGIN).ok).toBe(true);
	});

	test("unknown keys are dropped, as the Tauri updater ignores them", () => {
		const result = parseLauncherFeed(
			{
				...feed({ "windows-x86_64": { ...WINDOWS, format: "nsis" } }),
				channel: "stable",
			},
			ORIGIN
		);
		expect(result.ok && Object.keys(result.release.builds[0] ?? {})).toEqual([
			"arch",
			"kind",
			"os",
			"sha256",
			"size",
			"url",
		]);
	});

	test.each([
		["no version", { ...valid, version: undefined }],
		["a version that is not semver", { ...valid, version: "latest" }],
		["a version with a slash", { ...valid, version: "0.1.0/../0.0.9" }],
		["no pub_date", { ...valid, pub_date: undefined }],
		["a pub_date without a zone", { ...valid, pub_date: "2026-12-07 02:00" }],
		["notes that are not text", { ...valid, notes: 3 }],
		["no platforms", { ...valid, platforms: undefined }],
		[
			"a platform without a signature",
			feed({ "windows-x86_64": { url: WINDOWS.url } }),
		],
		[
			"a platform with an empty signature",
			feed({ "windows-x86_64": { ...WINDOWS, signature: "" } }),
		],
		[
			"a size that is not a positive integer",
			feed({ "windows-x86_64": { ...WINDOWS, size: -1 } }),
		],
		[
			"a url that is not http(s)",
			feed({ "windows-x86_64": { ...WINDOWS, url: "javascript:alert(1)" } }),
		],
		["an array", [valid]],
		["null", null],
	])("%s is invalid", (_label, data) => {
		const result = parseLauncherFeed(data, ORIGIN);
		expect(failure(result)).toBe("invalid");
	});
});

describe("parseLauncherFeed: which files the promo may link to", () => {
	test("a file on another origin is dropped, the rest stays", () => {
		const result = parseLauncherFeed(
			feed({
				"linux-x86_64": {
					...APPIMAGE,
					url: "https://evil.example/launcher/releases/0.1.0/Titan.AppImage",
				},
				"windows-x86_64": WINDOWS,
			}),
			ORIGIN
		);
		expect(result.ok && result.release.builds.map((b) => b.os)).toEqual([
			"windows",
		]);
	});

	test("a file URL loses its query and fragment; two queries on one file are one build", () => {
		const result = parseLauncherFeed(
			feed({
				"windows-x86_64": {
					...WINDOWS,
					url: `${WINDOWS.url}?X-Amz-Signature=abc&token=1#top`,
				},
				"windows-x86_64-nsis": { ...WINDOWS, url: `${WINDOWS.url}?v=2` },
			}),
			ORIGIN
		);
		expect(result.ok && result.release.builds.map((b) => b.url)).toEqual([
			WINDOWS.url,
		]);
	});

	test("lookalike origins are foreign too: http, another port, a subdomain, credentials", () => {
		for (const url of [
			"http://downloads.titan.tf/launcher/releases/0.1.0/x.exe",
			"https://downloads.titan.tf:8443/launcher/releases/0.1.0/x.exe",
			"https://evil.downloads.titan.tf/launcher/releases/0.1.0/x.exe",
			"https://downloads.titan.tf.evil.example/launcher/releases/0.1.0/x.exe",
			"https://user:pass@downloads.titan.tf/launcher/releases/0.1.0/x.exe",
		]) {
			const result = parseLauncherFeed(
				feed({ "windows-x86_64": { ...WINDOWS, url } }),
				ORIGIN
			);
			expect({ result: failure(result), url }).toEqual({
				result: "empty",
				url,
			});
		}
	});

	test("updater archives and unknown targets are not offered", () => {
		const result = parseLauncherFeed(
			feed({
				"darwin-aarch64": {
					...WINDOWS,
					url: `${FILES}/Titan%20Desktop.app.tar.gz`,
				},
				"linux-x86_64": {
					...APPIMAGE,
					url: `${FILES}/Titan%20Desktop_0.1.0_amd64.AppImage.tar.gz`,
				},
				"windows-x86_64": {
					...WINDOWS,
					url: `${FILES}/Titan%20Desktop_0.1.0_x64-setup.nsis.zip`,
				},
				"windows-sparc": WINDOWS,
				"freebsd-x86_64": APPIMAGE,
			}),
			ORIGIN
		);
		expect(result).toEqual({
			detail: "no installer in the release folder",
			ok: false,
			reason: "empty",
		});
	});
});

/** The systems a feed keeps when its Windows file has `url` instead. */
const keptWith = (url: string) => {
	const result = parseLauncherFeed(
		feed({
			"linux-x86_64": APPIMAGE,
			"windows-x86_64": { ...WINDOWS, url },
		}),
		ORIGIN
	);
	return result.ok ? result.release.builds.map((b) => b.os) : result.reason;
};

describe("parseLauncherFeed: only files in /launcher/releases/<version>/", () => {
	test("the right path is kept", () => {
		expect(keptWith(`${FILES}/Titan_0.1.0_x64-setup.exe`)).toEqual([
			"linux",
			"windows",
		]);
	});

	test("a feed version with a leading v means the folder without it", () => {
		expect(keptWith(`${ORIGIN}/launcher/releases/v0.1.0/x.exe`)).toEqual([
			"linux",
		]);
	});

	test.each([
		["another version's folder", "/launcher/releases/0.0.9/x.exe"],
		[
			"a folder whose name only starts with the version",
			"/launcher/releases/0.1.0-rc/x.exe",
		],
		["launcher/<version>/ without releases", "/launcher/0.1.0/x.exe"],
		["the version folder itself", "/launcher/releases/0.1.0/"],
		["outside /launcher/", "/files/releases/0.1.0/x.exe"],
		["the feed's own folder", "/launcher/x.exe"],
		["`..` out of the folder", "/launcher/releases/0.1.0/../0.0.9/x.exe"],
		["`..` out of /launcher/", "/launcher/releases/0.1.0/../../../x.exe"],
		["encoded `..`", "/launcher/releases/0.1.0/%2e%2e/%2E%2E/x.exe"],
		["half encoded `..`", "/launcher/releases/0.1.0/.%2e/0.0.9/x.exe"],
		["an encoded slash", "/launcher/releases/0.1.0/..%2f..%2fx.exe"],
		["an encoded backslash", "/launcher/releases/0.1.0/..%5C..%5Cx.exe"],
		["a backslash", "/launcher/releases/0.1.0/..\\..\\x.exe"],
		["a double encoded dot", "/launcher/releases/0.1.0/%252e%252e/x.exe"],
	])("%s is dropped", (_label, path) => {
		expect(keptWith(`${ORIGIN}${path}`)).toEqual(["linux"]);
	});
});

describe("parseLauncherFeed: sha256", () => {
	test("uppercase hex is kept, in lowercase", () => {
		const result = parseLauncherFeed(
			feed({
				"windows-x86_64": { ...WINDOWS, sha256: SHA_EXE.toUpperCase() },
			}),
			ORIGIN
		);
		expect(result.ok && result.release.builds[0]?.sha256).toBe(SHA_EXE);
	});

	test("no sha256 in the feed: the build is kept, its hash left to the sidecar", () => {
		const result = parseLauncherFeed(
			feed({ "linux-x86_64-deb": withoutSha256(DEB) }),
			ORIGIN
		);
		expect(result).toMatchObject({
			ok: true,
			release: { builds: [{ kind: "deb", sha256: null, url: DEB.url }] },
		});
	});

	test.each([
		["empty", ""],
		["null", null],
		["short (63 characters)", SHA_EXE.slice(1)],
		["long (65 characters)", `${SHA_EXE}0`],
		["not hex", `${SHA_EXE.slice(1)}g`],
		["with a prefix", `sha256:${SHA_EXE}`],
		["a number", 1234],
	])(
		"present but %s: that platform is dropped, no sidecar",
		(_label, sha256) => {
			expect(
				parseLauncherFeed(
					feed({
						"linux-x86_64": APPIMAGE,
						"windows-x86_64": { ...WINDOWS, sha256 },
					}),
					ORIGIN
				)
			).toMatchObject({
				ok: true,
				release: { builds: [{ os: "linux" }] },
			});
		}
	);

	test("only invalid sha256 values: no promo", () => {
		expect(
			failure(
				parseLauncherFeed(
					feed({ "windows-x86_64": { ...WINDOWS, sha256: "x" } }),
					ORIGIN
				)
			)
		).toBe("empty");
	});

	test("two keys for one file: a hash either states is kept", () => {
		const result = parseLauncherFeed(
			feed({
				"windows-x86_64": withoutSha256(WINDOWS),
				"windows-x86_64-nsis": WINDOWS,
			}),
			ORIGIN
		);
		expect(result.ok && result.release.builds).toMatchObject([
			{ sha256: SHA_EXE, url: WINDOWS.url },
		]);
	});

	test("two keys for one file with different hashes: the file is dropped", () => {
		const result = parseLauncherFeed(
			feed({
				"linux-x86_64": APPIMAGE,
				"windows-x86_64": WINDOWS,
				"windows-x86_64-nsis": { ...WINDOWS, sha256: SHA_DEB },
				"windows-x86_64-msi": withoutSha256(WINDOWS),
			}),
			ORIGIN
		);
		expect(result.ok && result.release.builds.map((b) => b.os)).toEqual([
			"linux",
		]);
	});

	test("normaliseSha256", () => {
		expect(normaliseSha256(SHA_DEB.toUpperCase())).toBe(SHA_DEB);
		expect(normaliseSha256(` ${SHA_DEB}`)).toBeNull();
		expect(normaliseSha256(null)).toBeNull();
	});
});

describe("the /downloads page re-renders with the feed", () => {
	test("its revalidate literal is LAUNCHER_FEED_REVALIDATE_SECONDS", () => {
		const page = readFileSync(
			new URL("../../app/(site)/downloads/page.tsx", import.meta.url),
			"utf8"
		);
		expect(page).toContain(
			`export const revalidate = ${LAUNCHER_FEED_REVALIDATE_SECONDS};`
		);
	});
});

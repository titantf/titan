/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { parseLauncherFeed } from "./feed";
import { FILES, feed, ORIGIN, SHA_DEB, SIG, WINDOWS } from "./feed-fixtures";

describe("parseLauncherFeed: a Mac disk image of an older release", () => {
	const macWith = (url: string, sha256?: string) => {
		const result = parseLauncherFeed(
			feed({
				"darwin-aarch64-dmg": { sha256, signature: SIG, url },
				"windows-x86_64": WINDOWS,
			}),
			ORIGIN
		);
		if (!("release" in result)) {
			throw new Error(result.reason);
		}
		return result.release.builds.filter((build) => build.os === "darwin");
	};
	const OLD = `${ORIGIN}/launcher/releases/0.0.9/Titan.Launcher_aarch64.dmg`;

	test("is kept and says its own version", () => {
		expect(macWith(OLD, SHA_DEB)).toEqual([
			{
				arch: "aarch64",
				kind: "dmg",
				os: "darwin",
				sha256: SHA_DEB,
				size: null,
				url: OLD,
				version: "0.0.9",
			},
		]);
	});

	test("one of this release has no version of its own", () => {
		expect(macWith(`${FILES}/x.dmg`, SHA_DEB)).toEqual([
			expect.not.objectContaining({ version: expect.anything() }),
		]);
	});

	test.each([
		["another host", "https://example.com/launcher/releases/0.0.9/x.dmg"],
		["not a version folder", `${ORIGIN}/launcher/releases/old/x.dmg`],
		["outside the releases", `${ORIGIN}/launcher/0.0.9/x.dmg`],
		["an encoded slash", `${ORIGIN}/launcher/releases/0.0.9/..%2fx.dmg`],
		["the folder itself", `${ORIGIN}/launcher/releases/0.0.9/`],
	])("%s is dropped", (_label, url) => {
		expect(macWith(url, SHA_DEB)).toEqual([]);
	});
});

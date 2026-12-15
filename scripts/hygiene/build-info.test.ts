// Build stamps (scripts/build-info): the commit an image shows is the one it
// was built from, or nothing.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
	parseStamp,
	publicEnvLines,
	resolveBuildInfo,
} from "../build-info/build-info";

const SHA = "357e37d7d0a1b2c3d4e5f60718293a4b5c6d7e8f";
const OTHER = "0000000000000000000000000000000000000001";
const NOW = new Date("2026-12-13T03:00:00Z");
const STAMP = `${SHA} 2026-12-13T02:59:00+08:00\n`;

const base = {
	app: "web",
	docsUrl: "https://docs.example.com/",
	env: {},
	now: NOW,
	stamp: "$Format:%H %cI$\n",
	version: "0.1.0",
};

describe("build info", () => {
	test("a checkout keeps the placeholder: no commit, no build, no link", () => {
		expect(parseStamp("$Format:%H %cI$")).toBeNull();
		const info = resolveBuildInfo({
			...base,
			env: { HYPE_BUILD: "2212", HYPE_SOURCE: "titantf/hype" },
		});
		expect(info.commit).toBeNull();
		expect(info.build).toBeNull();
		expect(info.source).toBeNull();
	});

	test("git archive stamp and build args", () => {
		const info = resolveBuildInfo({
			...base,
			env: {
				HYPE_BUILD: "2212",
				HYPE_COMMIT: SHA,
				HYPE_SOURCE: "titantf/hype",
			},
			stamp: STAMP,
		});
		expect(info).toEqual({
			app: "web",
			build: 2212,
			builtAt: NOW.toISOString(),
			commit: SHA,
			committedAt: "2026-12-12T18:59:00.000Z",
			docsUrl: "https://docs.example.com",
			source: "titantf/hype",
			version: "0.1.0",
		});
		expect(publicEnvLines(info)).toBe(
			`export NEXT_PUBLIC_BUILD_COMMIT=${SHA}\nexport NEXT_PUBLIC_BUILD_NUMBER=2212\nexport NEXT_PUBLIC_BUILD_SOURCE=titantf/hype\nexport NEXT_PUBLIC_BUILD_TIME=${NOW.toISOString()}\nexport NEXT_PUBLIC_BUILD_VERSION=0.1.0\n`
		);
	});

	test("the stamp alone is enough", () => {
		const info = resolveBuildInfo({ ...base, stamp: STAMP });
		expect(info.commit).toBe(SHA);
		expect(info.build).toBeNull();
	});

	test("a build arg that disagrees with the archive fails the build", () => {
		expect(() =>
			resolveBuildInfo({ ...base, env: { HYPE_COMMIT: OTHER }, stamp: STAMP })
		).toThrow("is not the archived commit");
	});

	test("malformed values fail the build", () => {
		expect(() =>
			resolveBuildInfo({ ...base, env: { HYPE_COMMIT: "357e37d" } })
		).toThrow("full commit sha");
		expect(() =>
			resolveBuildInfo({ ...base, env: { HYPE_BUILD: "12a" }, stamp: STAMP })
		).toThrow("not a number");
		expect(() =>
			resolveBuildInfo({
				...base,
				env: { HYPE_SOURCE: "a b; rm -rf /" },
				stamp: STAMP,
			})
		).toThrow("owner/repo");
	});

	test("an odd package version is left out", () => {
		const info = resolveBuildInfo({ ...base, version: "1.0 $(x)" });
		expect(info.version).toBeNull();
	});

	test("the stamp file is substituted by git archive", () => {
		const root = join(import.meta.dir, "..", "..");
		expect(readFileSync(join(root, ".gitattributes"), "utf8")).toContain(
			"scripts/build-info/commit.txt export-subst"
		);
		// A checkout (CI) has the placeholder, an archive the commit.
		const stamp = readFileSync(
			join(root, "scripts/build-info/commit.txt"),
			"utf8"
		);
		expect(stamp.startsWith("$Format:") || parseStamp(stamp) !== null).toBe(
			true
		);
	});
});

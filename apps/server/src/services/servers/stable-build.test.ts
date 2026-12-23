import { describe, expect, test } from "bun:test";

import {
	isNewerBuild,
	parseStableManifest,
	publishedBuildUpdate,
} from "./stable-build";

const COMMIT = "9cf210e5284ef82a24b1b3037bb21272ded7348d";

describe("publishedBuildUpdate (#1044)", () => {
	const stable = {
		build: 100,
		commit: COMMIT,
		major: 3,
		minor: 1,
		revision: 0,
		tag: "plugins-v3.1.0.100",
		version: "3.1.0.100",
	};
	const published = {
		build: 100,
		buildName: "plugins-v3.1.0.100",
		commit: COMMIT,
		major: 3,
		minor: 1,
		required: false,
		revision: 0,
	};

	test("the legacy stored build gives way to the release", () => {
		expect(
			publishedBuildUpdate(
				{
					buildName: "",
					commit: "fa03bb49",
					required: true,
					version: "2.1.100.1696",
				},
				stable
			)
		).toEqual(published);
	});

	test("a hand-typed or newer stored build gives way too (rollback)", () => {
		for (const version of ["9.9.9.9", "3.1.0.101"]) {
			expect(
				publishedBuildUpdate(
					{
						buildName: "Harvest Moon",
						commit: "a1b2c3d",
						required: false,
						version,
					},
					stable
				)
			).toEqual(published);
		}
	});

	test("same numbers with another commit or tag are rewritten, keeping required", () => {
		expect(
			publishedBuildUpdate(
				{
					buildName: "hand",
					commit: "fa03bb49",
					required: true,
					version: "3.1.0.100",
				},
				stable
			)
		).toEqual({ ...published, required: true });
	});

	test("already the release: nothing to write", () => {
		expect(
			publishedBuildUpdate(
				{
					buildName: "plugins-v3.1.0.100",
					commit: COMMIT.toUpperCase(),
					required: true,
					version: "3.1.0.100",
				},
				stable
			)
		).toBeNull();
	});
});

describe("isNewerBuild (#1072)", () => {
	test("compares every part as a number", () => {
		expect(isNewerBuild("3.2.1.504", "3.2.0.503")).toBe(true);
		expect(isNewerBuild("3.2.0.1000", "3.2.0.999")).toBe(true);
		expect(isNewerBuild("3.10.0.1", "3.9.0.900")).toBe(true);
		expect(isNewerBuild("3.2.0.503", "3.2.1.504")).toBe(false);
		expect(isNewerBuild("3.2.1.504", "3.2.1.504")).toBe(false);
	});

	test("a dev build, or nothing stored yet, is never newer", () => {
		expect(isNewerBuild("9.9.9-dev", "3.2.1.504")).toBe(false);
		expect(isNewerBuild("", "3.2.1.504")).toBe(false);
		expect(isNewerBuild("3.2.1.504", "")).toBe(false);
	});
});

describe("parseStableManifest (#952)", () => {
	test("reads the build of a plugins-stable manifest", () => {
		expect(
			parseStableManifest({
				commit: COMMIT,
				files: [],
				repo: "titantf/titan",
				schema: 1,
				tag: "plugins-v3.1.0.82",
				version: "3.1.0.82",
			})
		).toEqual({
			build: 82,
			commit: COMMIT,
			major: 3,
			minor: 1,
			revision: 0,
			tag: "plugins-v3.1.0.82",
			version: "3.1.0.82",
		});
	});

	test("anything else names no build", () => {
		const good = {
			commit: COMMIT,
			repo: "titantf/titan",
			tag: "plugins-v3.1.0.82",
			version: "3.1.0.82",
		};
		for (const body of [
			null,
			"3.1.0.82",
			{ ...good, repo: "someone/else" },
			{ ...good, version: "3.1.0-dev" },
			{ ...good, version: "3.1.0" },
			{ ...good, commit: "9cf210e5" },
			{ ...good, tag: "v3.1.0.82; rm -rf" },
			{ ...good, version: 82 },
		]) {
			expect(parseStableManifest(body)).toBeNull();
		}
	});
});

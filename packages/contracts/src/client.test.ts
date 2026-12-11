import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import {
	clientHeaderValue,
	compareVersions,
	isClientOutdated,
	MIN_CLIENT_VERSIONS,
	parseClientHeader,
} from "./client";

describe("client header", () => {
	test("round-trips app/version", () => {
		expect(parseClientHeader(clientHeaderValue("native", "1.4.0"))).toEqual({
			app: "native",
			version: "1.4.0",
		});
		expect(parseClientHeader("extension/0.1.0-beta.2")).toEqual({
			app: "extension",
			version: "0.1.0-beta.2",
		});
	});

	test("rejects unknown apps and malformed versions", () => {
		for (const value of [
			undefined,
			null,
			"",
			"native",
			"/1.0.0",
			"bot/1.0.0",
			"native/1.0",
			"native/latest",
		]) {
			expect(parseClientHeader(value)).toBeNull();
		}
	});
});

describe("compareVersions", () => {
	test("orders by major, minor, patch numerically", () => {
		expect(compareVersions("1.0.0", "1.0.0")).toBe(0);
		expect(compareVersions("1.2.0", "1.10.0")).toBe(-1);
		expect(compareVersions("2.0.0", "1.99.99")).toBe(1);
		expect(compareVersions("1.0.1", "1.0.0")).toBe(1);
		expect(compareVersions("1.0.0-rc.1", "1.0.0")).toBe(0);
	});

	test("returns null for non-semver input", () => {
		expect(compareVersions("dev", "1.0.0")).toBeNull();
	});
});

describe("isClientOutdated", () => {
	test("flags builds below the minimum only", () => {
		const minimum = { extension: "0.2.0", native: "1.3.0" };
		expect(isClientOutdated("native", "1.2.9", minimum)).toBe(true);
		expect(isClientOutdated("native", "1.3.0", minimum)).toBe(false);
		expect(isClientOutdated("extension", "1.0.0", minimum)).toBe(false);
	});

	test("never flags malformed versions or apps without a minimum", () => {
		expect(isClientOutdated("native", "dev", { native: "1.0.0" })).toBe(false);
		expect(isClientOutdated("extension", "0.0.1", {})).toBe(false);
	});

	test("current builds satisfy the shipped minimums", () => {
		const read = (path: string) =>
			JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
		const native = read("../../../apps/native/app.json");
		const extension = read("../../../apps/extension/package.json");
		expect(isClientOutdated("native", native.expo.version)).toBe(false);
		expect(isClientOutdated("extension", extension.version)).toBe(false);
		expect(MIN_CLIENT_VERSIONS.native).toBeDefined();
	});
});

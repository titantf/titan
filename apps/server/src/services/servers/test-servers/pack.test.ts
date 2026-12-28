// What goes on a test server (titantf/titan#667): only a release that looks as
// it should, never a Game API config, REST in Pawn as pinned for the live
// servers, and the plugin list read back. No database and no network.
import { describe, expect, test } from "bun:test";
import {
	isTestServerName,
	TEST_SERVER_NAME_MAX,
	testServerName,
} from "@hype/contracts/staff-test-servers";

import lock from "../../../../../../game/vendor/lock.json";
import { testPanel, testTarget } from "../hosts/targets";
import { RIPEXT, releaseOf } from "./pack";
import { parsePluginList } from "./plugin-list";
import { releaseManifest } from "./release.testing";

const ZIP_SHA = "a".repeat(64);
const manifest = (extra: string[] = []) => releaseManifest(ZIP_SHA, extra);

describe("the plugin release", () => {
	test("names the zip and the plugins that stay out", () => {
		const release = releaseOf(manifest());
		expect(release.url).toBe(
			"https://github.com/titantf/titan/releases/download/plugins-v3.2.5.1/titan-plugins.zip"
		);
		expect(release.sha256).toBe(ZIP_SHA);
		expect(release.version).toBe("3.2.5.1");
		expect(release.leftOut).toEqual([
			"addons/sourcemod/plugins/titan-admin.smx",
			"addons/sourcemod/plugins/disabled/titan-casino.smx",
		]);
	});

	test("is refused with a file in a strange place", () => {
		for (const path of [
			"cfg/server.cfg",
			"addons/sourcemod/../../cfg/server.cfg",
			"addons/sourcemod//x.smx",
			"/addons/sourcemod/x.smx",
		]) {
			expect(() => releaseOf(manifest([path]))).toThrow("strange place");
		}
	});

	test("is refused with a Game API config or without a plugin it needs", () => {
		expect(() =>
			releaseOf(manifest(["addons/sourcemod/configs/titan/api.cfg"]))
		).toThrow("Game API config");
		const whole = manifest();
		const files = whole.files.filter(({ path }) => !path.includes("titan-law"));
		expect(() => releaseOf({ ...whole, files })).toThrow("titan-law.smx");
	});

	test("is refused when it is not a Titan manifest", () => {
		const whole = manifest();
		for (const bad of [
			null,
			{},
			{ ...whole, repo: "someone/else" },
			{ ...whole, zip: { asset: "../x.zip", sha256: ZIP_SHA } },
			{ ...whole, zip: { asset: "x.zip", sha256: "short" } },
			{ ...whole, files: [] },
		]) {
			expect(() => releaseOf(bad)).toThrow("cannot be read");
		}
	});
});

test("REST in Pawn is the file the live servers get", () => {
	const { ripext } = lock.artifacts;
	expect(RIPEXT.sha256).toBe(ripext.sha256);
	expect(RIPEXT.urls).toEqual(ripext.urls);
});

test("the plugin list counts what runs and names what does not", () => {
	const list = parsePluginList([
		"[SM] Listing 4 plugins:",
		'  01 "Admin File Reader" (1.12.0.7268) by AlliedModders LLC',
		'  02 "Titan Chat" (3.2.5.1264) by Titan',
		'  03 "BROFIST" (3.2.5.1264) by MasterOfTheXP, titan.tf',
		'  04 <Failed> "Titan Law" (3.2.5.1264) by Titan',
		'  05 <Disabled> "Titan Maps" (3.2.5.1264) by Titan',
		'L 12/27/2026 - 10:42:48: "Bot<2><BOT><Red>" say "02 hi"',
	]);
	expect(list).toEqual({ broken: ["Titan Law"], running: 3, titan: 2 });
});

test("a test server's name always says that it is one", () => {
	expect(testServerName("  hats   plugin ")).toBe("Test hats plugin");
	expect(testServerName("My test box")).toBe("My test box");
	expect(isTestServerName("Fastest server")).toBe(false);
	// Alchemy takes names of up to 48 characters.
	expect(testServerName("x".repeat(TEST_SERVER_NAME_MAX)).length).toBeLessThan(
		48
	);
});

describe("the key of the test servers", () => {
	const env = {
		ALCHEMY_API_KEY: "live-key",
		ALCHEMY_API_URL: "https://panel.example",
		ALCHEMY_TEST_API_KEY: "test-key",
	};
	const ID = "a".repeat(24);

	test("is its own and may write", () => {
		expect(testTarget(env, ID)).toEqual({
			baseUrl: "https://panel.example",
			kind: "alchemy",
			remoteId: ID,
			token: "test-key",
			writes: true,
		});
		expect(testTarget(env, "../x")).toBeNull();
	});

	test("is never the key of the live servers", () => {
		expect(testPanel({ ...env, ALCHEMY_TEST_API_KEY: "live-key" })).toBeNull();
		expect(testPanel({ ...env, ALCHEMY_TEST_API_KEY: " " })).toBeNull();
		expect(testPanel({ ...env, ALCHEMY_API_URL: undefined })).toBeNull();
	});
});

// Update checks on a Mac after releases without a Mac build (#1564): what
// latest.json and latest-mac.json tell it, and when such a release is signed.
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { semver, YAML } from "bun";
import type { LatestJson } from "../release/desktop-assets";
import { keptMacUpdates, MAC_DOWNLOAD, MAC_UPDATES } from "../release/mac-feed";
import {
	claimScratch,
	latestOf,
	manifestOf,
	stageAll,
} from "./desktop-release-fixtures";

claimScratch();

const ORIGIN = "https://downloads.titan.tf";
const WINDOWS_FILES = {
	"Titan.Launcher_x64-setup.exe": "nsis",
	"Titan.Launcher_x64-setup.exe.sig": "sig-nsis",
};
const MAC_FILES = {
	"Titan Launcher.app.tar.gz": "tar",
	"Titan Launcher.app.tar.gz.sig": "sig-tar",
	"Titan.Launcher_aarch64.dmg": "dmg",
	"Titan.Launcher_aarch64.dmg.sig": "sig-dmg",
};
const MAC_VERSION = /\/releases\/([\d.]+)\//u;

const DESKTOP = join(import.meta.dir, "../../.github/workflows/desktop.yml");

interface Workflow {
	jobs: Record<string, { if: string; steps: Step[] } | undefined>;
}

interface Step {
	env?: Record<string, string>;
	run?: string;
}

interface Feeds {
	latest: LatestJson;
	mac: LatestJson;
}

/** A release with a Mac build: latest-mac.json is made as release-files.sh does. */
function fullRelease(version: string): Feeds {
	const dir = stageAll(`updates-${version}`, {
		"darwin-aarch64": MAC_FILES,
		"windows-x86_64": WINDOWS_FILES,
	});
	manifestOf(dir, { baseUrl: ORIGIN, version });
	const latest = latestOf(dir);
	const platforms = Object.fromEntries(
		Object.entries(latest.platforms).filter(([key]) =>
			key.startsWith("darwin-")
		)
	);
	return { latest, mac: { ...latest, platforms } };
}

/** A release without one: latest-mac.json stays as it is. */
function windowsRelease(version: string, live: Feeds): Feeds {
	const dir = stageAll(`updates-${version}`, {
		"windows-x86_64": WINDOWS_FILES,
	});
	manifestOf(dir, { baseUrl: ORIGIN, liveFeed: live.latest, version });
	return { latest: latestOf(dir), mac: live.mac };
}

/**
 * The version a Mac ends on after one check, as tauri-plugin-updater does it:
 * a feed that is not newer is up to date, a newer one needs a Mac entry.
 */
function check(installed: string, { latest, mac }: Feeds): string {
	const feed = semver.order(installed, "0.2.25") >= 0 ? mac : latest;
	if (semver.order(feed.version, installed) <= 0) {
		return installed;
	}
	const entry = MAC_UPDATES.map((key) => feed.platforms[key]).find(Boolean);
	const version = MAC_VERSION.exec(entry?.url ?? "")?.[1];
	if (!version) {
		throw new Error("Couldn't check for updates");
	}
	return version;
}

test("after releases without a Mac build, every Mac ends on the last Mac version", () => {
	const mac = fullRelease("0.2.26");
	const first = windowsRelease("0.2.27", mac);
	const second = windowsRelease("0.2.28", first);
	for (const feeds of [mac, first, second]) {
		// Up to date, and still so at the next check.
		expect(check("0.2.26", feeds)).toBe("0.2.26");
		expect(check("0.2.24", feeds)).toBe("0.2.26");
	}
	expect(second.latest.version).toBe("0.2.28");
	for (const key of [...MAC_UPDATES, MAC_DOWNLOAD]) {
		expect(second.latest.platforms[key]).toEqual(mac.latest.platforms[key]);
	}
	expect(check("0.2.26", fullRelease("0.2.29"))).toBe("0.2.29");
});

test("a Mac file that reads latest.json itself is not kept as an update", () => {
	// 0.2.24 would see the newer version of latest.json again after installing.
	const { latest } = fullRelease("0.2.24");
	expect(keptMacUpdates(latest, ORIGIN)).toEqual({});
	const kept = keptMacUpdates(fullRelease("0.2.25").latest, ORIGIN);
	expect(Object.keys(kept)).toEqual([...MAC_UPDATES]);
});

test("a Mac update entry that isn't a file of a release fails", () => {
	const { latest } = fullRelease("0.2.30");
	const entry = latest.platforms["darwin-aarch64"];
	for (const change of [
		{ url: "https://example.com/launcher/releases/0.2.30/T.app.tar.gz" },
		{ url: `${ORIGIN}/launcher/releases/0.2.30/T.dmg` },
		{ signature: "" },
	]) {
		const live = { platforms: { "darwin-aarch64": { ...entry, ...change } } };
		expect(() => keptMacUpdates(live, ORIGIN)).toThrow("no usable");
	}
});

test("signing reads each update test's own result, before the key is used", () => {
	const { sign } = (YAML.parse(readFileSync(DESKTOP, "utf8")) as Workflow).jobs;
	// One test passed and one without a machine is neither success nor cancelled.
	expect(sign?.if).toContain("needs.update.result != 'skipped'");
	expect(sign?.if).not.toContain("needs.update.result ==");
	const steps = sign?.steps ?? [];
	const checked = steps.findIndex(
		({ run }) => run === "bun scripts/release/mac-gate.ts --updates"
	);
	const signed = steps.findIndex(
		({ env }) => env && "TAURI_SIGNING_PRIVATE_KEY" in env
	);
	expect(checked).toBeGreaterThan(-1);
	expect(signed).toBeGreaterThan(checked);
});

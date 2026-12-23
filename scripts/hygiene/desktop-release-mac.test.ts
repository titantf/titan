// A release that GitHub had no Mac machine for: which systems it has
// (mac-gate.ts) and what its latest.json says about the Mac (mac-feed.ts).
import { expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { keptMacDownload, MAC_DOWNLOAD } from "../release/mac-feed";
import {
	type BuildJob,
	hasMacBuild,
	MAC_JOB,
	MAC_UPDATE_JOB,
	updateMatrix,
	updatesPassed,
	WINDOWS_JOB,
	WINDOWS_UPDATE_JOB,
} from "../release/mac-gate";
import {
	CLI_TIMEOUT_MS,
	claimScratch,
	latestOf,
	manifestOf,
	runManifestCli,
	stageAll,
} from "./desktop-release-fixtures";

claimScratch();

const NO_MACHINE =
	"The job was not acquired by Runner of type hosted even after multiple attempts";

const job = (name: string, extra: Partial<BuildJob> = {}): BuildJob => ({
	conclusion: "success",
	id: 1,
	name,
	runner_id: 7,
	steps: [{}],
	...extra,
});
const WINDOWS_OK = job(WINDOWS_JOB);
/** As GitHub reports a job no machine took (run 51026434966). */
const NEVER_STARTED = job(MAC_JOB, {
	conclusion: "cancelled",
	runner_id: 0,
	steps: [],
});

const gate = (jobs: BuildJob[], notes: string[] = []) =>
	hasMacBuild(jobs, () => Promise.resolve(notes));

test("both builds passed: the release has a Mac build", async () => {
	expect(await gate([WINDOWS_OK, job(MAC_JOB)])).toBe(true);
	expect(updateMatrix(true).include.map((leg) => leg.platform)).toEqual([
		"windows-latest",
		"macos-latest",
	]);
});

test("a Mac job that never got a machine leaves a Windows release", async () => {
	expect(await gate([WINDOWS_OK, NEVER_STARTED], [NO_MACHINE])).toBe(false);
	expect(updateMatrix(false).include.map((leg) => leg.platform)).toEqual([
		"windows-latest",
	]);
});

test.each([
	["failed", [WINDOWS_OK, job(MAC_JOB, { conclusion: "failure" })]],
	["ran out of time", [WINDOWS_OK, job(MAC_JOB, { conclusion: "cancelled" })]],
	["is not in the run", [WINDOWS_OK]],
	["is there twice", [WINDOWS_OK, job(MAC_JOB), job(MAC_JOB)]],
])("a Mac build that %s stops the release", async (_label, jobs) => {
	await expect(gate(jobs, [NO_MACHINE])).rejects.toThrow();
});

test("a waiting Mac job that somebody cancelled stops the release", async () => {
	await expect(
		gate([WINDOWS_OK, NEVER_STARTED], ["The run was canceled by @someone."])
	).rejects.toThrow("the Mac build ended cancelled");
});

test("without a Windows build there is no release", async () => {
	const failed = job(WINDOWS_JOB, { conclusion: "failure" });
	await expect(gate([failed, job(MAC_JOB)])).rejects.toThrow("Windows build");
	const waiting = { ...NEVER_STARTED, name: WINDOWS_JOB };
	await expect(gate([waiting, job(MAC_JOB)], [NO_MACHINE])).rejects.toThrow(
		"Windows build"
	);
});

const UPDATE_OK = job(WINDOWS_UPDATE_JOB);
const updates = (jobs: BuildJob[], mac = true, notes = [NO_MACHINE]) =>
	updatesPassed(jobs, mac, () => Promise.resolve(notes));

test("the update tests are named after the matrix", () => {
	const names = updateMatrix(true).include.map(
		(leg) => `update (${leg.platform}, ${leg["updater-key"]})`
	);
	expect(names).toEqual([WINDOWS_UPDATE_JOB, MAC_UPDATE_JOB]);
});

test("signing goes on when every update test passed", async () => {
	expect(await updates([UPDATE_OK, job(MAC_UPDATE_JOB)])).toBe(true);
	expect(await updates([UPDATE_OK], false)).toBe(true);
});

test("a Mac update test that never got a machine doesn't stop signing", async () => {
	const waiting = { ...NEVER_STARTED, name: MAC_UPDATE_JOB };
	expect(await updates([UPDATE_OK, waiting])).toBe(false);
	await expect(updates([UPDATE_OK, waiting], true, [])).rejects.toThrow(
		"the Mac update test ended cancelled"
	);
});

test.each([WINDOWS_UPDATE_JOB, MAC_UPDATE_JOB])(
	"%s out of time stops signing",
	async (name) => {
		const jobs = [UPDATE_OK, job(MAC_UPDATE_JOB)].map((one) =>
			one.name === name ? { ...one, conclusion: "cancelled" } : one
		);
		await expect(updates(jobs)).rejects.toThrow("ended cancelled");
	}
);

test("a Windows update test that never started stops signing", async () => {
	const waiting = { ...NEVER_STARTED, name: WINDOWS_UPDATE_JOB };
	await expect(updates([waiting, job(MAC_UPDATE_JOB)])).rejects.toThrow(
		"the Windows update test ended cancelled"
	);
});

const ORIGIN = "https://downloads.titan.tf";
const DMG = {
	signature: "sig-dmg",
	url: `${ORIGIN}/launcher/releases/0.0.9/Titan.Launcher_0.0.9_aarch64.dmg`,
	sha256: "ab".repeat(32),
	size: 15,
};
const MAC_APP = {
	...DMG,
	url: `${ORIGIN}/launcher/releases/0.0.9/T.app.tar.gz`,
};
const LIVE = {
	version: "0.0.9",
	platforms: {
		"darwin-aarch64": MAC_APP,
		"darwin-aarch64-app": MAC_APP,
		[MAC_DOWNLOAD]: DMG,
		"windows-x86_64": { ...DMG, url: "https://example.com/old.exe" },
	},
};
const WINDOWS_FILES = {
	"Titan.Launcher_0.1.0_x64-setup.exe": "nsis",
	"Titan.Launcher_0.1.0_x64-setup.exe.sig": "sig-nsis",
};
const MAC_FILES = {
	"Titan Launcher.app.tar.gz": "tar",
	"Titan Launcher.app.tar.gz.sig": "sig-tar",
};

test("a Windows release keeps the last Mac disk image, but no update that reads latest.json itself", () => {
	const dir = stageAll("keep-mac", { "windows-x86_64": WINDOWS_FILES });
	manifestOf(dir, { baseUrl: ORIGIN, liveFeed: LIVE });
	const { platforms, version } = latestOf(dir);
	expect(version).toBe("0.1.0");
	expect(Object.keys(platforms).sort()).toEqual([
		MAC_DOWNLOAD,
		"windows-x86_64",
		"windows-x86_64-nsis",
	]);
	expect(platforms[MAC_DOWNLOAD]).toEqual(DMG);
	expect(platforms["windows-x86_64"]).toMatchObject({
		url: expect.stringContaining("/0.1.0/"),
	});
});

test("a release with a Mac build never takes the old one", () => {
	const dir = stageAll("keep-mac-both", {
		"darwin-aarch64": MAC_FILES,
		"windows-x86_64": WINDOWS_FILES,
	});
	expect(() => manifestOf(dir, { baseUrl: ORIGIN, liveFeed: LIVE })).toThrow(
		"without a Mac build"
	);
});

test.each([
	["no feed", null],
	["no disk image", { platforms: {} }],
	["another host", { url: DMG.url.replace("downloads.", "files.") }],
	["a way out of the folder", { url: `${ORIGIN}/launcher/releases/../x.dmg` }],
	["not a disk image", { url: MAC_APP.url }],
	["no signature", { signature: "" }],
	["a bad hash", { sha256: "xyz" }],
	["no size", { size: undefined }],
])("a live feed with %s fails", (_label, change) => {
	const live =
		change === null || "platforms" in change
			? change
			: { platforms: { [MAC_DOWNLOAD]: { ...DMG, ...change } } };
	expect(() => keptMacDownload(live, ORIGIN)).toThrow("no usable");
});

test(
	"the workflow passes the live feed as a file",
	() => {
		const dir = stageAll("keep-mac-cli", { "windows-x86_64": WINDOWS_FILES });
		const live = join(dir, "..", "live.json");
		writeFileSync(live, JSON.stringify(LIVE));
		const run = runManifestCli(dir, "--base-url", ORIGIN, "--keep-mac", live);
		expect(run.stderr).toBe("");
		expect(run.status).toBe(0);
		expect(latestOf(dir).platforms[MAC_DOWNLOAD]).toEqual(DMG);
	},
	CLI_TIMEOUT_MS
);

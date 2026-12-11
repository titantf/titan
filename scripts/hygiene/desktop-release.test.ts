// Desktop release glue (scripts/release/desktop-assets.ts): the read-only
// build job stages bundles, the write-token publish job turns them into the
// release (latest.json + SHA256SUMS). supply-desktop-release-build-runs-with-write-token.
import { describe, expect, test } from "bun:test";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { LatestEntry } from "../release/desktop-assets";
import {
	buildLatestJson,
	manifest,
	releaseAssetName,
	sha256sums,
	stage,
	updaterBundle,
} from "../release/desktop-assets";
import {
	bundleOf,
	downloadsOrigin,
	isInstaller,
	releaseUrls,
	signedBundles,
} from "../release/launcher-feed";
import {
	CLI_TIMEOUT_MS,
	claimScratch,
	fakeBuild,
	fileOf,
	hex,
	latestOf,
	manifestOf,
	runManifestCli,
	stageAll,
	tmp,
} from "./desktop-release-fixtures";

claimScratch();

describe("asset names", () => {
	test("spaces become dots and the macOS updater tarball gets its arch", () => {
		expect(
			releaseAssetName("/b/Titan Desktop_0.1.0_aarch64.dmg", "darwin-aarch64")
		).toBe("Titan.Desktop_0.1.0_aarch64.dmg");
		expect(
			releaseAssetName("/b/Titan Desktop.app.tar.gz", "darwin-aarch64")
		).toBe("Titan.Desktop_aarch64.app.tar.gz");
		expect(
			releaseAssetName("/b/Titan Desktop.app.tar.gz.sig", "darwin-x86_64")
		).toBe("Titan.Desktop_x86_64.app.tar.gz.sig");
		expect(() =>
			releaseAssetName("/b/evil$(id).exe", "windows-x86_64")
		).toThrow();
	});

	test("the updater bundle needs its signature next to it", () => {
		expect(
			updaterBundle(
				["a_x64-setup.exe", "a_x64-setup.exe.sig", "a.msi"],
				"windows-x86_64"
			)
		).toBe("a_x64-setup.exe");
		expect(updaterBundle(["a.msi", "a.msi.sig"], "windows-x86_64")).toBe(
			"a.msi"
		);
		expect(updaterBundle(["a.AppImage"], "linux-x86_64")).toBeNull();
	});
});

describe("stage + manifest", () => {
	const assets = join(tmp, "assets");
	const mac = fakeBuild(join(tmp, "mac-arm"), {
		"Titan Desktop_0.1.0_aarch64.dmg": "dmg-arm",
		"Titan Desktop.app.tar.gz": "tar-arm",
		"Titan Desktop.app.tar.gz.sig": "sig-arm\n",
	});
	mkdirSync(join(tmp, "mac-arm", "Titan Desktop.app"));
	const macIntel = fakeBuild(join(tmp, "mac-x64"), {
		"Titan Desktop_0.1.0_x64.dmg": "dmg-x64",
		"Titan Desktop.app.tar.gz": "tar-x64",
		"Titan Desktop.app.tar.gz.sig": "sig-x64",
	});
	// What tauri-cli 2.12.4 signs with createUpdaterArtifacts: every Linux
	// and Windows bundle, the macOS tarball, never the .dmg.
	const linux = fakeBuild(join(tmp, "linux"), {
		"titan-desktop_0.1.0_amd64.AppImage": "appimage",
		"titan-desktop_0.1.0_amd64.AppImage.sig": "sig-linux",
		"titan-desktop_0.1.0_amd64.deb": "deb",
		"titan-desktop_0.1.0_amd64.deb.sig": "sig-deb\n",
		"titan-desktop-0.1.0-1.x86_64.rpm": "rpm",
		"titan-desktop-0.1.0-1.x86_64.rpm.sig": "sig-rpm",
	});
	const windows = fakeBuild(join(tmp, "windows"), {
		"Titan Desktop_0.1.0_x64-setup.exe": "exe",
		"Titan Desktop_0.1.0_x64-setup.exe.sig": "sig-exe",
		"Titan Desktop_0.1.0_x64_en-US.msi": "msi",
		"Titan Desktop_0.1.0_x64_en-US.msi.sig": "sig-msi",
	});

	test("stages files only, with an updater fragment per platform", () => {
		const names = stage(
			[...mac, join(tmp, "mac-arm", "Titan Desktop.app")],
			"darwin-aarch64",
			join(assets, "desktop-darwin-aarch64")
		);
		expect(names.sort()).toEqual([
			"Titan.Desktop_0.1.0_aarch64.dmg",
			"Titan.Desktop_aarch64.app.tar.gz",
			"Titan.Desktop_aarch64.app.tar.gz.sig",
		]);
		stage(macIntel, "darwin-x86_64", join(assets, "desktop-darwin-x86_64"));
		stage(linux, "linux-x86_64", join(assets, "desktop-linux-x86_64"));
		stage(windows, "windows-x86_64", join(assets, "desktop-windows-x86_64"));
		const fragment = JSON.parse(
			readFileSync(
				join(assets, "desktop-darwin-aarch64", "updater-darwin-aarch64.json"),
				"utf8"
			)
		);
		expect(fragment).toEqual({
			key: "darwin-aarch64",
			file: "Titan.Desktop_aarch64.app.tar.gz",
			signature: "sig-arm",
		});
	});

	test("an unsigned build stages bundles without a fragment", () => {
		const out = join(tmp, "unsigned");
		stage(
			fakeBuild(join(tmp, "win"), {
				"Titan Desktop_0.1.0_x64-setup.exe": "exe",
			}),
			"windows-x86_64",
			out
		);
		expect(readdirSync(out)).toEqual(["Titan.Desktop_0.1.0_x64-setup.exe"]);
	});

	test("writes latest.json and SHA256SUMS over every release file", () => {
		mkdirSync(join(assets, "desktop-sbom"), { recursive: true });
		writeFileSync(join(assets, "desktop-sbom", "titan-desktop.cdx.json"), "{}");
		const names = manifestOf(assets);
		expect(names).toContain("latest.json");
		expect(names).toContain("SHA256SUMS");
		expect(names).toContain("titan-desktop.cdx.json");
		expect(names.some((n) => n.startsWith("updater-"))).toBe(false);
		const release = join(assets, "release");
		const latest = JSON.parse(
			readFileSync(join(release, "latest.json"), "utf8")
		);
		expect(Object.keys(latest.platforms).sort()).toEqual([
			"darwin-aarch64",
			"darwin-aarch64-app",
			"darwin-x86_64",
			"darwin-x86_64-app",
			"linux-x86_64",
			"linux-x86_64-appimage",
			"linux-x86_64-deb",
			"linux-x86_64-rpm",
			"windows-x86_64",
			"windows-x86_64-msi",
			"windows-x86_64-nsis",
		]);
		expect(latest.platforms["darwin-x86_64"]).toEqual({
			signature: "sig-x64",
			url: "https://github.com/titantf/hype/releases/download/desktop-v0.1.0/Titan.Desktop_x86_64.app.tar.gz",
			sha256: hex("tar-x64"),
			size: "tar-x64".length,
		});
		// Every entry's digest is of the bytes in release/, the ones uploaded.
		for (const entry of Object.values<LatestEntry>(latest.platforms)) {
			const data = readFileSync(join(release, fileOf(entry.url)));
			expect(entry.sha256).toBe(hex(data));
			expect(entry.size).toBe(data.byteLength);
		}
		const sums = readFileSync(join(release, "SHA256SUMS"), "utf8")
			.trim()
			.split("\n");
		expect(sums.length).toBe(names.length - 1);
		expect(sums).toContain(`${hex("deb")}  titan-desktop_0.1.0_amd64.deb`);
	});

	test("each signed bundle gets an <os>-<arch>-<bundle> entry with its own signature", () => {
		const { platforms } = latestOf(assets);
		const url = (file: string) =>
			`https://github.com/titantf/hype/releases/download/desktop-v0.1.0/${file}`;
		expect(platforms["linux-x86_64-deb"]).toEqual({
			signature: "sig-deb",
			url: url("titan-desktop_0.1.0_amd64.deb"),
			sha256: hex("deb"),
			size: 3,
		});
		expect(platforms["linux-x86_64-rpm"].signature).toBe("sig-rpm");
		expect(platforms["windows-x86_64-msi"]).toEqual({
			signature: "sig-msi",
			url: url("Titan.Desktop_0.1.0_x64_en-US.msi"),
			sha256: hex("msi"),
			size: 3,
		});
		// The plain updater entry and its bundle twin name the same file.
		expect(platforms["windows-x86_64-nsis"]).toEqual(
			platforms["windows-x86_64"]
		);
		expect(platforms["linux-x86_64-appimage"]).toEqual(
			platforms["linux-x86_64"]
		);
		expect(platforms["darwin-aarch64-app"]).toEqual(
			platforms["darwin-aarch64"]
		);
		// These .dmg files have no signature, so no entry points at them.
		const files = Object.values(platforms).map((entry) => fileOf(entry.url));
		expect(files.some((file) => file.endsWith(".dmg"))).toBe(false);
	});

	test("every installer gets a sha256sum sidecar, listed and in SHA256SUMS", () => {
		const release = join(assets, "release");
		const installers = [
			"Titan.Desktop_0.1.0_aarch64.dmg",
			"Titan.Desktop_0.1.0_x64-setup.exe",
			"Titan.Desktop_0.1.0_x64.dmg",
			"Titan.Desktop_0.1.0_x64_en-US.msi",
			"titan-desktop-0.1.0-1.x86_64.rpm",
			"titan-desktop_0.1.0_amd64.AppImage",
			"titan-desktop_0.1.0_amd64.deb",
		];
		const sidecars = readdirSync(release).filter((n) => n.endsWith(".sha256"));
		expect(sidecars.sort()).toEqual(
			installers.map((n) => `${n}.sha256`).sort()
		);
		const sums = readFileSync(join(release, "SHA256SUMS"), "utf8");
		for (const name of installers) {
			const body = readFileSync(join(release, `${name}.sha256`), "utf8");
			// One sha256sum line naming the file itself, as `sha256sum <file>` prints it.
			expect(body).toBe(`${hex(readFileSync(join(release, name)))}  ${name}\n`);
			expect(sums).toContain(`${hex(body)}  ${name}.sha256\n`);
			expect(sums).toContain(body);
		}
	});

	test(
		"the CLI lists the sidecars it wrote",
		() => {
			const dir = stageAll("cli-sidecars", {
				"linux-x86_64": { "t.AppImage": "a", "t.AppImage.sig": "s" },
			});
			const run = runManifestCli(dir);
			expect(run.stdout.trim().split("\n")).toEqual([
				"SHA256SUMS",
				"latest.json",
				"t.AppImage",
				"t.AppImage.sha256",
				"t.AppImage.sig",
			]);
		},
		CLI_TIMEOUT_MS
	);

	test("a staged file named like a sidecar fails", () => {
		const dir = stageAll("sidecar-clash", {
			"linux-x86_64": { "t.deb": "1", "t.deb.sha256": "forged" },
		});
		expect(() => manifestOf(dir)).toThrow(
			"staged t.deb.sha256 clashes with the sidecar of t.deb"
		);
	});

	test("an unsigned .deb gets no entry", () => {
		const dir = stageAll("unsigned-deb", {
			"linux-x86_64": {
				"t_0.1.0_amd64.AppImage": "appimage",
				"t_0.1.0_amd64.AppImage.sig": "sig-linux",
				"t_0.1.0_amd64.deb": "deb",
			},
		});
		const names = manifestOf(dir);
		expect(names).toContain("t_0.1.0_amd64.deb");
		// It still ships with its sidecar.
		expect(names).toContain("t_0.1.0_amd64.deb.sha256");
		expect(Object.keys(latestOf(dir).platforms).sort()).toEqual([
			"linux-x86_64",
			"linux-x86_64-appimage",
		]);
	});

	test("two entries with one key fail", () => {
		const dir = stageAll("dupe-keys", {
			"linux-x86_64": {
				"a.AppImage": "a",
				"a.AppImage.sig": "s",
				"a.deb": "1",
				"a.deb.sig": "s1",
				"b.deb": "2",
				"b.deb.sig": "s2",
			},
		});
		expect(() => manifestOf(dir)).toThrow(
			"two updater bundles for linux-x86_64-deb"
		);
		const twice = stageAll("dupe-fragments", {
			"linux-x86_64": { "a.AppImage": "a", "a.AppImage.sig": "s" },
		});
		mkdirSync(join(twice, "copy"));
		writeFileSync(join(twice, "copy", "b.AppImage"), "b");
		writeFileSync(join(twice, "copy", "b.AppImage.sig"), "s");
		writeFileSync(
			join(twice, "copy", "updater-linux-x86_64.json"),
			JSON.stringify({
				key: "linux-x86_64",
				file: "b.AppImage",
				signature: "s",
			})
		);
		expect(() => manifestOf(twice)).toThrow(
			"two updater bundles for linux-x86_64"
		);
	});

	test("an empty signature fails", () => {
		const dir = stageAll("empty-sig", {
			"linux-x86_64": {
				"a.AppImage": "a",
				"a.AppImage.sig": "s",
				"a.deb": "1",
				"a.deb.sig": " \n",
			},
		});
		expect(() => manifestOf(dir)).toThrow(
			"empty signature for linux-x86_64-deb"
		);
	});

	test("two platforms producing the same asset name fail", () => {
		const dir = join(tmp, "dupes");
		fakeBuild(join(dir, "a"), { "same.bin": "1" });
		fakeBuild(join(dir, "b"), { "same.bin": "2" });
		expect(() =>
			manifest({
				dir,
				repo: "o/r",
				tag: "t",
				version: "1",
				notes: "",
				now: new Date(),
			})
		).toThrow("duplicate release asset same.bin");
	});
});

describe("--base-url", () => {
	const builds = {
		"windows-x86_64": {
			"Titan Desktop_0.1.0_x64-setup.exe": "exe",
			"Titan Desktop_0.1.0_x64-setup.exe.sig": "sig-exe",
		},
	};

	test("entries point at <origin>/launcher/releases/<version>/<file>", () => {
		const dir = stageAll("base-url", builds);
		manifestOf(dir, { baseUrl: "https://downloads.titan.tf/" });
		expect(latestOf(dir).platforms["windows-x86_64"].url).toBe(
			"https://downloads.titan.tf/launcher/releases/0.1.0/Titan.Desktop_0.1.0_x64-setup.exe"
		);
	});

	test("without it the urls stay the GitHub release downloads", () => {
		const dir = stageAll("default-url", builds);
		manifestOf(dir);
		expect(latestOf(dir).platforms["windows-x86_64"].url).toBe(
			"https://github.com/titantf/hype/releases/download/desktop-v0.1.0/Titan.Desktop_0.1.0_x64-setup.exe"
		);
	});

	test("only a bare https origin and a plain semver version", () => {
		expect(downloadsOrigin("https://downloads.titan.tf")).toBe(
			"https://downloads.titan.tf"
		);
		for (const bad of [
			"downloads.titan.tf",
			"http://downloads.titan.tf",
			"https://downloads.titan.tf/launcher",
			"https://downloads.titan.tf/?a=1",
			"https://downloads.titan.tf/#x",
			"https://u:p@downloads.titan.tf",
		]) {
			expect(() => downloadsOrigin(bad), bad).toThrow("--base-url");
		}
		const input = { repo: "o/r", tag: "t", baseUrl: "https://d.example" };
		expect(releaseUrls({ ...input, version: "1.2.3-rc.1+b.7" })("a+b c")).toBe(
			"https://d.example/launcher/releases/1.2.3-rc.1+b.7/a%2Bb%20c"
		);
		for (const version of ["v1.2.3", "1.2", "../1.2.3", "1.2.3/x"]) {
			expect(() => releaseUrls({ ...input, version }), version).toThrow(
				"--version"
			);
		}
		// Checked before manifest writes anything.
		const dir = stageAll("bad-base-url", builds);
		expect(() => manifestOf(dir, { baseUrl: "https://d.example/x" })).toThrow();
		expect(readdirSync(dir)).not.toContain("release");
	});

	test(
		"the CLI passes --base-url through",
		() => {
			const dir = stageAll("cli-base-url", builds);
			const run = runManifestCli(
				dir,
				"--base-url",
				"https://downloads.titan.tf"
			);
			expect(run.status, run.stderr).toBe(0);
			expect(latestOf(dir).platforms["windows-x86_64"].url).toStartWith(
				"https://downloads.titan.tf/launcher/releases/0.1.0/"
			);
		},
		CLI_TIMEOUT_MS
	);
});

test("helpers", () => {
	expect(
		buildLatestJson({
			entries: [
				{
					key: "linux-x86_64",
					file: "a b",
					signature: "s",
					sha256: hex("x"),
					size: 1,
				},
			],
			notes: "",
			now: new Date(0),
			repo: "o/r",
			tag: "desktop-v1",
			version: "1",
		}).platforms["linux-x86_64"]
	).toEqual({
		signature: "s",
		url: "https://github.com/o/r/releases/download/desktop-v1/a%20b",
		sha256: hex("x"),
		size: 1,
	});
	expect(
		sha256sums([
			{ name: "b", data: new Uint8Array([1]) },
			{ name: "a", data: new Uint8Array([2]) },
		]).split("\n")[0]
	).toEndWith("  a");
	expect(
		signedBundles(
			[
				"a.rpm",
				"a.rpm.sig",
				"a.deb",
				"a.dmg",
				"a.dmg.sig",
				"a.zip",
				"a.zip.sig",
			],
			"darwin-aarch64"
		)
	).toEqual([
		{ file: "a.dmg", key: "darwin-aarch64-dmg" },
		{ file: "a.rpm", key: "darwin-aarch64-rpm" },
	]);
	expect(
		signedBundles(["a.dmg", "a.zip", "a.zip.sig"], "darwin-aarch64")
	).toEqual([]);
	expect(
		[
			"x-setup.exe",
			"x.msi",
			"x.AppImage",
			"x.deb",
			"x.rpm",
			"x.app.tar.gz",
			"x.dmg",
		].map(bundleOf)
	).toEqual(["nsis", "msi", "appimage", "deb", "rpm", "app", "dmg"]);
	expect(
		["a.EXE", "a.AppImage", "a.dmg", "a.app.tar.gz", "a.sig", "a.sha256"].map(
			isInstaller
		)
	).toEqual([true, true, true, false, false, false]);
});

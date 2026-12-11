/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import type { LauncherBuild } from "./platforms";
import {
	buildLabel,
	detectVisitor,
	installerKindOf,
	isLauncherArch,
	isLauncherOs,
	otherBuilds,
	pickBuild,
	shortSha256,
} from "./platforms";

const UA = {
	android:
		"Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
	chromeos:
		"Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
	iphone:
		"Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
	linux:
		"Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0",
	linuxArm:
		"Mozilla/5.0 (X11; Linux aarch64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
	mac: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15",
	windows:
		"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
};

const build = (
	os: LauncherBuild["os"],
	kind: LauncherBuild["kind"],
	arch: LauncherBuild["arch"] = "x86_64",
	size: number | null = null
): LauncherBuild => ({
	arch,
	kind,
	os,
	sha256: "0".repeat(64),
	size,
	url: `https://downloads.titan.tf/launcher/releases/0.1.0/${os}-${arch}.${kind}`,
});

const EXE = build("windows", "exe");
const MSI = build("windows", "msi");
const APPIMAGE = build("linux", "appimage");
const DEB = build("linux", "deb");
const RELEASE = [DEB, MSI, APPIMAGE, EXE];

describe("isLauncherOs and isLauncherArch", () => {
	test("Tauri's names only, exact case", () => {
		expect(["windows", "linux", "darwin"].every(isLauncherOs)).toBe(true);
		for (const value of ["Windows", "macos", "ios", "", "constructor"]) {
			expect(isLauncherOs(value)).toBe(false);
		}
		expect(["x86_64", "aarch64", "i686", "armv7"].every(isLauncherArch)).toBe(
			true
		);
		for (const value of ["x64", "arm64", "sparc", "", "toString"]) {
			expect(isLauncherArch(value)).toBe(false);
		}
	});
});

describe("detectVisitor", () => {
	test("the client hint wins over the user agent", () => {
		expect(detectVisitor({ platform: "Windows", userAgent: UA.mac })).toEqual({
			arm: false,
			os: "windows",
		});
		expect(detectVisitor({ platform: "macOS", userAgent: UA.windows }).os).toBe(
			"darwin"
		);
		expect(detectVisitor({ platform: "Linux", userAgent: "" }).os).toBe(
			"linux"
		);
	});

	test("hints for systems without a desktop build give no system", () => {
		for (const platform of ["Android", "Chrome OS", "Chromium OS", "iOS"]) {
			expect(detectVisitor({ platform, userAgent: UA.linux }).os).toBeNull();
		}
	});

	test("no hint, an empty or unknown one: the user agent decides", () => {
		expect(detectVisitor({ userAgent: UA.windows }).os).toBe("windows");
		expect(detectVisitor({ platform: "", userAgent: UA.linux }).os).toBe(
			"linux"
		);
		expect(detectVisitor({ platform: "Unknown", userAgent: UA.mac }).os).toBe(
			"darwin"
		);
		expect(
			detectVisitor({ platform: "constructor", userAgent: UA.mac }).os
		).toBe("darwin");
	});

	test("phones, tablets and ChromeOS are not Linux or macOS", () => {
		for (const userAgent of [UA.android, UA.iphone, UA.chromeos]) {
			expect(detectVisitor({ userAgent }).os).toBeNull();
		}
	});

	test("ARM from the user agent", () => {
		expect(detectVisitor({ userAgent: UA.linuxArm })).toEqual({
			arm: true,
			os: "linux",
		});
		expect(detectVisitor({ userAgent: UA.linux }).arm).toBe(false);
	});
});

describe("pickBuild", () => {
	test("Windows gets the setup .exe before the .msi", () => {
		expect(pickBuild(RELEASE, { arm: false, os: "windows" })).toBe(EXE);
		expect(pickBuild([MSI], { arm: false, os: "windows" })).toBe(MSI);
	});

	test("Linux gets the AppImage before the .deb", () => {
		expect(pickBuild(RELEASE, { arm: false, os: "linux" })).toBe(APPIMAGE);
		expect(pickBuild([DEB], { arm: false, os: "linux" })).toBe(DEB);
	});

	test("no build for the system, or no system: no main build", () => {
		expect(pickBuild(RELEASE, { arm: false, os: "darwin" })).toBeNull();
		expect(pickBuild(RELEASE, { arm: false, os: null })).toBeNull();
	});

	test("ARM: its own build first; x86_64 only where the system emulates it", () => {
		const armAppImage = build("linux", "appimage", "aarch64");
		expect(
			pickBuild([...RELEASE, armAppImage], { arm: true, os: "linux" })
		).toBe(armAppImage);
		expect(pickBuild(RELEASE, { arm: true, os: "linux" })).toBeNull();
		expect(pickBuild(RELEASE, { arm: true, os: "windows" })).toBe(EXE);
	});

	test("a Mac gets the Apple Silicon disk image, though its browser says Intel", () => {
		const armDmg = build("darwin", "dmg", "aarch64");
		const intelDmg = build("darwin", "dmg");
		const mac = detectVisitor({ userAgent: UA.mac });
		expect(mac).toEqual({ arm: false, os: "darwin" });
		expect(pickBuild([...RELEASE, armDmg], mac)).toBe(armDmg);
		expect(pickBuild([...RELEASE, intelDmg, armDmg], mac)).toBe(armDmg);
		expect(pickBuild([...RELEASE, intelDmg], mac)).toBe(intelDmg);
		expect(pickBuild([armDmg], { arm: false, os: "windows" })).toBeNull();
		expect(otherBuilds([...RELEASE, armDmg], EXE).at(-1)).toBe(armDmg);
	});

	test("an x86_64 machine never gets an ARM build", () => {
		const armExe = build("windows", "exe", "aarch64");
		expect(pickBuild([armExe], { arm: false, os: "windows" })).toBeNull();
	});
});

describe("otherBuilds", () => {
	test("everything but the main build, Windows first, then by kind", () => {
		expect(otherBuilds(RELEASE, EXE)).toEqual([MSI, APPIMAGE, DEB]);
		expect(otherBuilds(RELEASE, null)).toEqual([EXE, MSI, APPIMAGE, DEB]);
	});
});

describe("labels", () => {
	test("buildLabel names the system, a non-x86_64 architecture and the kind", () => {
		expect(buildLabel(EXE)).toBe("Windows installer");
		expect(buildLabel(MSI)).toBe("Windows MSI installer");
		expect(buildLabel(APPIMAGE)).toBe("Linux AppImage");
		expect(buildLabel(DEB)).toBe("Linux .deb package");
		expect(buildLabel(build("linux", "appimage", "aarch64"))).toBe(
			"Linux ARM64 AppImage"
		);
		expect(buildLabel(build("darwin", "dmg", "aarch64"))).toBe(
			"macOS Apple Silicon disk image"
		);
		expect(buildLabel(build("darwin", "dmg"))).toBe("macOS disk image");
	});

	test("shortSha256 keeps the first 8 and the last 4 characters", () => {
		expect(
			shortSha256(
				"1a2b3c4d00000000000000000000000000000000000000000000000000009f0e"
			)
		).toBe("1a2b3c4d…9f0e");
	});

	test("installerKindOf: installers only, any case", () => {
		expect(installerKindOf("/launcher/0.1.0/Titan_x64-setup.exe")).toBe("exe");
		expect(installerKindOf("/launcher/0.1.0/Titan_amd64.AppImage")).toBe(
			"appimage"
		);
		expect(installerKindOf("/launcher/0.1.0/Titan.AppImage.tar.gz")).toBeNull();
		expect(installerKindOf("/launcher/0.1.0/Titan.nsis.zip")).toBeNull();
		expect(installerKindOf("/launcher/latest.json")).toBeNull();
	});
});

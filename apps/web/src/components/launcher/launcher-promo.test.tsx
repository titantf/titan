/// <reference types="bun" />

// The launcher promo's markup in each state the visitor can be in.
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import type { LauncherBuild, LauncherRelease } from "@/lib/launcher/platforms";

import { LAUNCHER_COPY } from "./launcher-copy";
import { MainDownload, OtherPlatforms } from "./launcher-download";
import { LauncherPromoView } from "./launcher-promo-view";

const FILES = "https://downloads.titan.tf/launcher/releases/0.1.0";
const SHA_EXE =
	"1a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d5e6f708192a3b4c5d6e79f0e";
const EXE: LauncherBuild = {
	arch: "x86_64",
	kind: "exe",
	os: "windows",
	sha256: SHA_EXE,
	size: 8_830_000,
	url: `${FILES}/Titan%20Desktop_0.1.0_x64-setup.exe`,
};
const APPIMAGE: LauncherBuild = {
	arch: "x86_64",
	kind: "appimage",
	os: "linux",
	sha256: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
	size: 92_400_000,
	url: `${FILES}/Titan%20Desktop_0.1.0_amd64.AppImage`,
};
const DEB: LauncherBuild = {
	arch: "x86_64",
	kind: "deb",
	os: "linux",
	sha256: "fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210",
	size: null,
	url: `${FILES}/Titan%20Desktop_0.1.0_amd64.deb`,
};
const DMG: LauncherBuild = {
	arch: "aarch64",
	kind: "dmg",
	os: "darwin",
	sha256: "abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789",
	size: 6_300_000,
	url: `${FILES}/Titan.Desktop_0.1.0_aarch64.dmg`,
};
const RELEASE: LauncherRelease = {
	builds: [EXE, APPIMAGE, DEB],
	pubDate: "2026-12-07T02:00:00Z",
	version: "0.1.0",
};

/** A disabled control, as an attribute (the button's classes name the state). */
const DISABLED = /\sdisabled(?:=|\s|>)|aria-disabled="true"/u;

/** The list is named by its "Other platforms" label. */
const LABELLED_LIST =
	/<span[^>]* id="(?<id>[^"]+)"[^>]*>Other platforms<\/span><ul aria-labelledby="\1"/u;
const HREF = /<a [^>]*href="(?<href>[^"]+)"/gu;
/** The main slot with nothing inside. */
const EMPTY_MAIN = /^<div [^>]*data-launcher-main="none"[^>]*><\/div>$/u;
const UNSIGNED = LAUNCHER_COPY.unsignedWindows.replace("'", "&#x27;");
const UNNOTARIZED = LAUNCHER_COPY.unnotarizedMac
	.replace("&", "&amp;")
	.replace(">", "&gt;");

const links = (html: string) => [...html.matchAll(HREF)].map((m) => m[1]);
const count = (html: string, text: string) => html.split(text).length - 1;

describe("LauncherPromoView before hydration (server markup)", () => {
	test.each(["banner", "compact"] as const)(
		"%s: copy, version, every build in the list with its checks, no main button",
		(variant) => {
			const html = renderToStaticMarkup(
				<LauncherPromoView release={RELEASE} variant={variant} />
			);
			expect(html).toContain('data-promo="launcher"');
			expect(html).toContain(`data-variant="${variant}"`);
			expect(html).toContain(`>${LAUNCHER_COPY.title}</h2>`);
			expect(html).toContain("v0.1.0");
			expect(html).toContain(
				variant === "banner"
					? LAUNCHER_COPY.body.replace("'", "&#x27;")
					: LAUNCHER_COPY.compactBody
			);
			// The visitor's system is not known yet: the main slot is empty.
			expect(html).toContain('data-launcher-main="none"');
			expect(html).not.toContain(LAUNCHER_COPY.button);
			expect(html).toContain(LAUNCHER_COPY.others);
			// The version links to its own section of the release notes.
			expect(html).toContain(">v0.1.0 release notes</a>");
			expect(links(html)).toEqual([
				"http://localhost:4000/docs/help/launcher-releases#v0-1-0",
				"http://localhost:4000/docs/help/apps#titan-desktop",
				EXE.url,
				APPIMAGE.url,
				DEB.url,
			]);
			for (const build of RELEASE.builds) {
				expect(html).toContain(`title="${build.sha256}"`);
			}
			expect(count(html, UNSIGNED)).toBe(1);
			expect(html).not.toMatch(DISABLED);
			expect(html.toLowerCase()).not.toContain("coming soon");
			expect(html).not.toContain("macOS");
		}
	);
});

describe("MainDownload", () => {
	test("Windows: the button, its build, version, size, SHA-256 and the unsigned line", () => {
		const html = renderToStaticMarkup(
			<MainDownload
				choice={{
					others: [APPIMAGE, DEB],
					picked: EXE,
					visitor: { arm: false, os: "windows" },
				}}
				release={RELEASE}
			/>
		);
		expect(html).toContain('data-launcher-main="button"');
		expect(html).toContain(`href="${EXE.url}"`);
		expect(html).toContain(LAUNCHER_COPY.button);
		expect(html).toContain("Windows installer · v0.1.0 · 8.4 MiB");
		expect(html).toContain("SHA-256 1a2b3c4d…9f0e");
		expect(html).toContain(`title="${SHA_EXE}"`);
		expect(html).toContain(
			'aria-label="Copy the SHA-256 of the Windows installer"'
		);
		expect(html).toContain(UNSIGNED);
		expect(html).not.toMatch(DISABLED);
	});

	test("Linux, a build without a size: version only, SHA-256, no Windows line", () => {
		const html = renderToStaticMarkup(
			<MainDownload
				choice={{
					others: [],
					picked: DEB,
					visitor: { arm: false, os: "linux" },
				}}
				release={RELEASE}
			/>
		);
		expect(html).toContain("Linux .deb package · v0.1.0<");
		expect(html).toContain("SHA-256 fedcba98…3210");
		expect(html).not.toContain(UNSIGNED);
	});

	test("macOS: the Apple Silicon disk image with the first-open line", () => {
		const html = renderToStaticMarkup(
			<MainDownload
				choice={{
					others: RELEASE.builds,
					picked: DMG,
					visitor: { arm: false, os: "darwin" },
				}}
				release={{ ...RELEASE, builds: [...RELEASE.builds, DMG] }}
			/>
		);
		expect(html).toContain('data-launcher-main="button"');
		expect(html).toContain(`href="${DMG.url}"`);
		expect(html).toContain("macOS Apple Silicon disk image · v0.1.0 · ");
		expect(html).toContain(UNNOTARIZED);
		expect(html).not.toContain(UNSIGNED);
		expect(html).not.toMatch(DISABLED);
	});

	test.each([
		["macOS", { arm: false, os: "darwin" as const }],
		["a phone", { arm: true, os: null }],
		["ARM Linux", { arm: true, os: "linux" as const }],
	])("no build for %s: the slot is empty, no sentence", (_label, visitor) => {
		const html = renderToStaticMarkup(
			<MainDownload
				choice={{ others: RELEASE.builds, picked: null, visitor }}
				release={RELEASE}
			/>
		);
		expect(html).toMatch(EMPTY_MAIN);
		expect(html).toContain("max-sm:hidden");
	});
});

describe("OtherPlatforms", () => {
	test("a labelled list of chips with sizes and SHA-256, in this tab", () => {
		const html = renderToStaticMarkup(
			<OtherPlatforms builds={[APPIMAGE, DEB]} />
		);
		expect(html).toContain("Linux AppImage · 88 MiB");
		expect(html).toContain("Linux .deb package<");
		expect(html).toContain("SHA-256 01234567…cdef");
		expect(html).toContain(`title="${DEB.sha256}"`);
		expect(html).not.toContain(UNSIGNED);
		expect(html).toMatch(LABELLED_LIST);
		expect(html).not.toContain('target="_blank"');
	});

	test("the unsigned line sits with the Windows entry only", () => {
		const html = renderToStaticMarkup(
			<OtherPlatforms builds={[EXE, APPIMAGE]} />
		);
		const items = html.split("<li").slice(1);
		expect(items).toHaveLength(2);
		expect(items[0]).toContain("Windows installer");
		expect(items[0]).toContain(UNSIGNED);
		expect(items[1]).not.toContain(UNSIGNED);
	});

	test("nothing left: no list", () => {
		expect(renderToStaticMarkup(<OtherPlatforms builds={[]} />)).toBe("");
	});
});

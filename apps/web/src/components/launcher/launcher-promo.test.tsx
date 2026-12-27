/// <reference types="bun" />

// The launcher promo's markup in each state the visitor can be in.
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import type { LauncherBuild, LauncherRelease } from "@/lib/launcher/platforms";

import { LAUNCHER_COPY } from "./launcher-copy";
import {
	LAUNCHER_FILES_ID,
	LauncherFiles,
	MainDownload,
} from "./launcher-download";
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
const DISABLED = /\sdisabled(?:=|\s|>)|aria-disabled="true"/;
const HREF = /<a [^>]*href="([^"]+)"/g;
const UNSIGNED = LAUNCHER_COPY.unsignedWindows.replace("'", "&#x27;");
const UNNOTARIZED = LAUNCHER_COPY.unnotarizedMac
	.replace("&", "&amp;")
	.replace(">", "&gt;");

const links = (html: string) => [...html.matchAll(HREF)].map((m) => m[1]);
const count = (html: string, text: string) => html.split(text).length - 1;

describe("LauncherPromoView before hydration (server markup)", () => {
	const html = renderToStaticMarkup(<LauncherPromoView release={RELEASE} />);

	test("the banner: headline, one line, one button to the Windows installer", () => {
		expect(html).toContain('data-promo="launcher"');
		expect(html).toContain(`>${LAUNCHER_COPY.title}</h2>`);
		expect(html).toContain(LAUNCHER_COPY.body.replace("'", "&#x27;"));
		expect(count(html, "data-launcher-main=")).toBe(1);
		expect(html).toContain('data-launcher-main="file"');
		expect(html).toContain("Windows installer · v0.1.0 · 8.4 MiB");
		expect(html).not.toMatch(DISABLED);
		expect(html.toLowerCase()).not.toContain("coming soon");
	});

	test("under it every file with its SHA-256, the Windows note once, the docs", () => {
		// Both docs links go to pages the docs app has (help/launcher*.mdx).
		expect(links(html)).toEqual([
			EXE.url,
			EXE.url,
			APPIMAGE.url,
			DEB.url,
			"/docs/help/launcher",
			"/docs/help/launcher-releases",
		]);
		for (const build of RELEASE.builds) {
			expect(html).toContain(`title="${build.sha256}"`);
		}
		expect(count(html, UNSIGNED)).toBe(1);
		expect(html).not.toContain("macOS");
	});

	test("the window is one sized picture, for no screen reader", () => {
		expect(html).toContain(
			'srcSet="/launcher/home-900.webp 900w, /launcher/home-1700.webp 1700w"'
		);
		expect(count(html, 'alt=""')).toBe(1);
		expect(html).toContain('width="1180"');
		expect(html).toContain('height="760"');
		// The largest thing on /downloads: it doesn't wait for the page's styles.
		expect(html).toContain('loading="eager"');
		expect(html.toLowerCase()).toContain('fetchpriority="high"');
	});

	test("no release yet: the same banner, nothing to click but the folded list", () => {
		const waiting = renderToStaticMarkup(<LauncherPromoView release={null} />);
		expect(waiting).toContain(`>${LAUNCHER_COPY.title}</h2>`);
		expect(waiting).not.toContain("data-launcher-main");
		expect(waiting).toContain("invisible");
	});
});

describe("MainDownload", () => {
	test("a Mac: the Apple Silicon disk image", () => {
		const html = renderToStaticMarkup(
			<MainDownload
				picked={DMG}
				release={{ ...RELEASE, builds: [...RELEASE.builds, DMG] }}
			/>
		);
		expect(links(html)).toEqual([DMG.url]);
		expect(html).toContain("macOS Apple Silicon disk image · v0.1.0 · ");
		expect(html).toContain(LAUNCHER_COPY.button);
		expect(html).not.toMatch(DISABLED);
	});

	test("a build without a size: the version only", () => {
		const html = renderToStaticMarkup(
			<MainDownload picked={DEB} release={RELEASE} />
		);
		expect(html).toContain("Linux .deb package · v0.1.0<");
	});

	test("no build for this system (a phone): the same button goes to the list", () => {
		const html = renderToStaticMarkup(
			<MainDownload picked={null} release={RELEASE} />
		);
		expect(html).toContain('data-launcher-main="list"');
		expect(links(html)).toEqual([`#${LAUNCHER_FILES_ID}`]);
		expect(html).toContain("Windows, Linux · v0.1.0<");
	});
});

describe("LauncherFiles", () => {
	const html = renderToStaticMarkup(
		<LauncherFiles builds={[APPIMAGE, DMG, EXE, DEB]} />
	);

	test("a list per system, Windows first, chips with sizes, in this tab", () => {
		expect(links(html)).toEqual([EXE.url, APPIMAGE.url, DEB.url, DMG.url]);
		expect(html).toContain("Linux AppImage · 88 MiB");
		expect(html).toContain("SHA-256 01234567…cdef");
		expect(html).toContain(
			'aria-label="Copy the SHA-256 of the Windows installer"'
		);
		expect(html).toContain(`id="${LAUNCHER_FILES_ID}"`);
		expect(html).not.toContain('target="_blank"');
	});

	test("each system's note once, and not again when it stands above", () => {
		expect(count(html, UNSIGNED)).toBe(1);
		expect(count(html, UNNOTARIZED)).toBe(1);
		const noted = renderToStaticMarkup(
			<LauncherFiles builds={[EXE, DMG]} noted="windows" />
		);
		expect(noted).not.toContain(UNSIGNED);
		expect(noted).toContain(UNNOTARIZED);
	});
});

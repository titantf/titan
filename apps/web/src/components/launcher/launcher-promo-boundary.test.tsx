/// <reference types="bun" />

// LauncherPromo, the server part: its Suspense boundary and what it renders
// for each answer of the feed. The feed module is replaced, so no ENV and no
// network are needed.
import { describe, expect, mock, test } from "bun:test";
import type { ReactElement } from "react";
import { isValidElement, Suspense } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import type { LauncherRelease } from "@/lib/launcher/platforms";

const RELEASE: LauncherRelease = {
	builds: [
		{
			arch: "x86_64",
			kind: "exe",
			os: "windows",
			sha256:
				"1a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d5e6f708192a3b4c5d6e79f0e",
			size: 8_830_000,
			url: "https://downloads.titan.tf/launcher/releases/0.1.0/Titan_0.1.0_x64-setup.exe",
		},
	],
	pubDate: "2026-12-07T02:00:00Z",
	version: "0.1.0",
};

let answer: LauncherRelease | null = null;
/** The order the promo asked Next for the request and read the feed. */
const steps: string[] = [];
mock.module("@/lib/launcher/release", () => ({
	getLauncherRelease: () => {
		steps.push("feed");
		return Promise.resolve(answer);
	},
}));
/** Whether the visitor's cookie says the strip was closed. */
let stripClosed = false;
mock.module("./launcher-strip-server", () => ({
	isLauncherStripClosed: () => Promise.resolve(stripClosed),
}));
// Only connection() is replaced: other test files share this module.
const nextServer = await import("next/server");
mock.module("next/server", () => ({
	...nextServer,
	connection: () => {
		steps.push("connection");
		return Promise.resolve();
	},
}));

const { LauncherPromo } = await import("./launcher-promo");

interface Props {
	variant: "banner" | "compact";
}

/** The boundary's child rendered as the server would, after the feed. */
async function renderInside(boundary: ReactElement) {
	const child = (boundary.props as { children: ReactElement<Props> }).children;
	const load = child.type as (props: Props) => Promise<ReactElement | null>;
	const element = await load(child.props);
	return element ? renderToStaticMarkup(element) : "";
}

describe("LauncherPromo", () => {
	test("sits in a Suspense boundary with an empty fallback, so no page waits on the feed", () => {
		const element = LauncherPromo({ variant: "compact" });
		expect(isValidElement(element)).toBe(true);
		expect(element.type).toBe(Suspense);
		expect((element.props as { fallback?: unknown }).fallback).toBeNull();
	});

	test("it waits for connection() before it reads the feed", async () => {
		steps.length = 0;
		answer = null;
		await renderInside(LauncherPromo({ variant: "banner" }));
		expect(steps).toEqual(["connection", "feed"]);
	});

	test("no valid release: nothing at all", async () => {
		answer = null;
		expect(await renderInside(LauncherPromo({ variant: "banner" }))).toBe("");
	});

	test("a release: the promo in the asked form", async () => {
		answer = RELEASE;
		const html = await renderInside(LauncherPromo({ variant: "compact" }));
		expect(html).toContain('data-promo="launcher"');
		expect(html).toContain('data-variant="compact"');
	});

	test("a visitor who closed the strip: no strip, and the feed is not read", async () => {
		answer = RELEASE;
		stripClosed = true;
		steps.length = 0;
		expect(await renderInside(LauncherPromo({ variant: "compact" }))).toBe("");
		expect(steps).toEqual(["connection"]);
		stripClosed = false;
	});

	test("the banner ignores the strip's cookie", async () => {
		answer = RELEASE;
		stripClosed = true;
		const html = await renderInside(LauncherPromo({ variant: "banner" }));
		expect(html).toContain('data-variant="banner"');
		stripClosed = false;
	});
});

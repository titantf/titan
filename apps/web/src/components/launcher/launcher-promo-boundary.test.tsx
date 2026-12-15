/// <reference types="bun" />

// LauncherPromo, the server part: its Suspense boundary and what it renders
// for each answer of the feed. The feed module is replaced, so no ENV and no
// network are needed.
import { describe, expect, mock, test } from "bun:test";
import { isValidElement, type ReactElement, Suspense } from "react";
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
	className?: string;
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
		const element = LauncherPromo({});
		expect(isValidElement(element)).toBe(true);
		expect(element.type).toBe(Suspense);
		expect((element.props as { fallback?: unknown }).fallback).toBeNull();
	});

	test("it waits for connection() before it reads the feed", async () => {
		steps.length = 0;
		answer = null;
		await renderInside(LauncherPromo({}));
		expect(steps).toEqual(["connection", "feed"]);
	});

	test("no valid release: nothing at all", async () => {
		answer = null;
		expect(await renderInside(LauncherPromo({}))).toBe("");
	});

	test("a release: the banner", async () => {
		answer = RELEASE;
		const html = await renderInside(LauncherPromo({}));
		expect(html).toContain('data-promo="launcher"');
		expect(html).toContain(">v0.1.0</span>");
	});
});

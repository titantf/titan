/// <reference types="bun" />

// The favourite star on the server list and the Play card, and the
// Favourites filter in the list's toolbar: what each state draws.

import { describe, expect, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { NO_FILTERS } from "./browser-model";
import { BrowserToolbar } from "./browser-toolbar";
import { FavoriteStar } from "./favorite-toggle";

const html = (node: ReactNode) =>
	renderToStaticMarkup(
		<QueryClientProvider client={new QueryClient()}>{node}</QueryClientProvider>
	);

const star = (on: boolean, signedIn: boolean) =>
	html(
		<FavoriteStar
			on={on}
			seed={{ address: "sg1.example:27015", name: "Server 1" }}
			serverId="000000000000000000000001"
			signedIn={signedIn}
		/>
	);

const SIZE = /class="[^"]*\bsize-11\b[^"]*\bmd:size-8\b/;
const FAVOURITES_OFF =
	/<button aria-pressed="false"[^>]*>.*?Favourites<span[^>]*>3<\/span><\/button>/;
const FAVOURITES_ON = /<button aria-pressed="true"[^>]*>.*?Favourites/;
const ALL_OFF = /<button aria-pressed="false"[^>]*>All/;

describe("favourite star", () => {
	test("off: a button that adds", () => {
		const out = star(false, true);
		expect(out).toStartWith("<button");
		expect(out).toContain('aria-label="Add to favourites"');
		expect(out).toContain('type="button"');
		expect(out).not.toContain('data-on=""');
		expect(out).not.toContain("fill-current");
	});

	test("on: a filled star that removes", () => {
		const out = star(true, true);
		expect(out).toContain('aria-label="Remove from favourites"');
		expect(out).toContain('data-on=""');
		expect(out).toContain("fill-current");
	});

	test("signed out: the Steam sign-in link, back to this page", () => {
		const out = star(false, false);
		expect(out).toStartWith("<a");
		expect(out).toContain('aria-label="Sign in to add to favourites"');
		expect(out).toContain('href="/api/auth/steam/sign-in?callbackURL=');
		expect(out).not.toContain("<button");
	});

	test("one 44 px box (32 px from md) in every state, so nothing moves", () => {
		for (const out of [
			star(false, true),
			star(true, true),
			star(false, false),
		]) {
			expect(out).toMatch(SIZE);
		}
	});
});

describe("Favourites filter", () => {
	const toolbar = (favorites: number | null, on = false) =>
		html(
			<BrowserToolbar
				favorites={favorites}
				filters={{ ...NO_FILTERS, favorites: on }}
				kinds={[{ count: 2, key: "featured", label: "Featured" }]}
				onChange={() => undefined}
				total={9}
			/>
		);

	test("hidden signed out", () => {
		expect(toolbar(null)).not.toContain("Favourites");
	});

	test("signed in it leads the tabs with its count", () => {
		const out = toolbar(3);
		expect(out).toMatch(FAVOURITES_OFF);
		expect(out.indexOf("Favourites")).toBeLessThan(out.indexOf("All"));
	});

	test("on, it is pressed and All is not", () => {
		const out = toolbar(0, true);
		expect(out).toMatch(FAVOURITES_ON);
		expect(out).toMatch(ALL_OFF);
	});
});

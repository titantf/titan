/// <reference types="bun" />

// The builder's "Fetch my loadout": the button signed in and out, and a
// message with Retry for a private backpack and for Steam being down.

import { describe, expect, test } from "bun:test";
import { TF_CLASSES } from "@hype/contracts/tf2-creations/common";
import type { PlayerEquipped } from "@hype/contracts/tf2-steam";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";

import { ME_QUERY_KEY } from "@/lib/live/query-keys";

import { FetchLoadout } from "./fetch-loadout";
import type { SteamLoadout } from "./use-steam-loadout";

const NOTHING = Object.fromEntries(
	TF_CLASSES.map((cls) => [cls, []])
) as unknown as PlayerEquipped["classes"];

const EQUIPPED: PlayerEquipped = {
	classes: NOTHING,
	fetchedAt: "2026-12-23T10:00:00.000Z",
	private: false,
	stale: false,
	steamId: "76561198000000201",
};

const idle = () => undefined;

function render(steam: Partial<SteamLoadout> = {}, signedIn = true): string {
	const client = new QueryClient();
	if (signedIn) {
		client.setQueryData(ME_QUERY_KEY, { id: "viewer" });
	}
	return renderToStaticMarkup(
		<QueryClientProvider client={client}>
			<FetchLoadout
				backTo="/loadout?tab=tf2&c=spy"
				cls="spy"
				steam={{
					equipped: null,
					fetch: idle,
					fetching: false,
					forget: idle,
					pickClass: idle,
					trouble: null,
					...steam,
				}}
			/>
		</QueryClientProvider>
	);
}

describe("fetch my loadout", () => {
	test("signed in, one button as wide as the phone and no message yet", () => {
		const html = render();
		expect(html).toContain("Fetch my loadout");
		expect(html).toContain("w-full");
		expect(html).toContain("sm:w-auto");
		expect(html).not.toContain("Retry");
	});

	test("signed out, it leads to Steam sign-in and back to this loadout", () => {
		const html = render({}, false);
		expect(html).toContain("Sign in to fetch my loadout");
		expect(html).toContain(encodeURIComponent("/loadout?tab=tf2&c=spy"));
	});

	test("a private backpack says how to open it, with Retry", () => {
		const html = render({ trouble: "private" });
		expect(html).toContain('role="alert"');
		expect(html).toContain("Your TF2 backpack is private");
		expect(html).toContain("https://steamcommunity.com/my/edit/settings");
		expect(html).toContain("Retry");
	});

	test("Steam down says so, with Retry", () => {
		const html = render({ trouble: "steam-down" });
		expect(html).toContain('role="alert"');
		expect(html).toContain("Steam isn&#x27;t answering");
		expect(html).toContain("Retry");
	});

	test("an older read says it is one, with Retry", () => {
		const html = render({ equipped: { ...EQUIPPED, stale: true } });
		expect(html).toContain("Steam isn&#x27;t answering");
		expect(html).toContain("This is what you had equipped");
		expect(html).toContain("Retry");
	});

	test("a class with nothing equipped is named", () => {
		expect(render({ equipped: EQUIPPED })).toContain(
			"You have nothing equipped on Spy"
		);
	});
});

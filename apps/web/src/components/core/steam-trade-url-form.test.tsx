/// <reference types="bun" />

// The Steam trade URL form of Settings > Privacy and the Bank (#1525).

import { describe, expect, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";

import { FULL_SIGN_IN_LABEL } from "@/lib/full-sign-in";
import { ME_QUERY_KEY } from "@/lib/live/query-keys";

import { SteamTradeUrlForm } from "./steam-trade-url-form";

const SAVED =
	"https://steamcommunity.com/tradeoffer/new/?partner=1&token=ab_C-1";

const html = (saved: string, inGame = false) => {
	const client = new QueryClient();
	client.setQueryData(ME_QUERY_KEY, {
		inGame,
		user: { steamId: "76561197960265729" },
	});
	return renderToStaticMarkup(
		<QueryClientProvider client={client}>
			<SteamTradeUrlForm id="steam-trade-url" saved={saved} />
		</QueryClientProvider>
	);
};

describe("SteamTradeUrlForm", () => {
	test("no URL yet: an empty field, no error and no token", () => {
		const out = html("");
		expect(out).toContain('id="steam-trade-url"');
		expect(out).toContain("Required to get items from the Bank.");
		expect(out).not.toContain("Invalid");
		expect(out).not.toContain("token: ");
	});

	test("a saved URL is accepted and its token stays covered", () => {
		const out = html(SAVED);
		expect(out).not.toContain("Invalid");
		expect(out).toContain("token: ••••••••");
		// Neither the line below nor the field itself shows it.
		expect(out).toContain("token=••••••••");
		expect(out).not.toContain("ab_C-1");
	});

	test("in game: Continue with Steam instead of the field (#1561)", () => {
		const out = html("", true);
		expect(out).toContain(FULL_SIGN_IN_LABEL);
		expect(out).not.toContain("<input");
	});

	test("the URL of another Steam account is refused (#1738)", () => {
		const out = html(SAVED.replace("partner=1", "partner=2"));
		expect(out).toContain("another Steam account");
		expect(out).not.toContain("Invalid Steam");
	});

	test("anything that is not a Steam trade offer URL is refused", () => {
		expect(html("https://example.com/")).toContain(
			"Invalid Steam trade offer URL."
		);
		expect(html(`${SAVED}&next=1`)).toContain("Invalid Steam trade offer URL.");
	});
});

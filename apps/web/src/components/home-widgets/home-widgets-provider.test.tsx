/// <reference types="bun" />
// A save sends the whole layout: an edit made while one is on its way must
// stay, and Customise must start from what the account has now.
import { afterEach, expect, test } from "bun:test";
import type { NavLayout } from "@hype/contracts/nav-layout";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";

import { toggleWidget } from "@/lib/home-widgets";
import { ME_QUERY_KEY } from "@/lib/live/query-keys";

import { HomeWidgetsProvider, useHomeWidgets } from "./home-widgets-provider";

const OWNER = "65f000000000000000000001";
const LAYOUTS_KEY = ["me", "nav-layout", OWNER];

const realFetch = globalThis.fetch;
afterEach(() => {
	globalThis.fetch = realFetch;
});

/** What the provider gives the panel of a signed-in player. */
function openHome() {
	const client = new QueryClient();
	client.setQueryData(ME_QUERY_KEY, { user: { id: OWNER } });
	client.setQueryData(LAYOUTS_KEY, { home: null, launcher: null, web: null });
	const got: ReturnType<typeof useHomeWidgets>[] = [];
	const Panel = () => {
		got.push(useHomeWidgets());
		return null;
	};
	renderToStaticMarkup(
		<QueryClientProvider client={client}>
			<HomeWidgetsProvider initial={null} signedIn>
				<Panel />
			</HomeWidgetsProvider>
		</QueryClientProvider>
	);
	return { client, home: got[0] as ReturnType<typeof useHomeWidgets> };
}

test("an edit after a save counts as later than the server's time", async () => {
	/** The server's clock is an hour ahead of this PC's. */
	const storedAt = Date.now() + 3_600_000;
	const sent: NavLayout[] = [];
	const answers: (() => void)[] = [];
	const waiting: (() => void)[] = [];
	globalThis.fetch = ((_path: string, init?: RequestInit) => {
		const layout = JSON.parse(String(init?.body)) as NavLayout;
		sent.push(layout);
		waiting.shift()?.();
		return new Promise<Response>((resolve) => {
			answers.push(() =>
				resolve(
					Response.json({
						...layout,
						updatedAt: new Date(storedAt).toISOString(),
					})
				)
			);
		});
	}) as unknown as typeof fetch;
	const nextSave = () =>
		new Promise<void>((resolve) => {
			waiting.push(resolve);
		});

	const { client, home } = openHome();
	const first = nextSave();
	home.edit((layout, now) => toggleWidget(layout, "hunt", now));
	await first;
	// Made while the first save is on its way.
	home.edit((layout, now) => toggleWidget(layout, "farm", now));
	const second = nextSave();
	answers[0]?.();
	await new Promise((resolve) => setTimeout(resolve, 20));
	home.edit((layout, now) => toggleWidget(layout, "santa", now));
	await second;

	expect(sent).toHaveLength(2);
	expect(new Set(sent[1]?.sections[0]?.hidden)).toEqual(
		new Set(["hunt", "farm", "santa"])
	);
	expect(Date.parse(sent[1]?.updatedAt ?? "")).toBeGreaterThan(storedAt);
	answers[1]?.();
	client.clear();
});

test("Customise reads the account's layout again", () => {
	const { client, home } = openHome();
	expect(client.getQueryState(LAYOUTS_KEY)?.isInvalidated).toBe(false);
	home.setEditing(true);
	expect(client.getQueryState(LAYOUTS_KEY)?.isInvalidated).toBe(true);
	client.clear();
});

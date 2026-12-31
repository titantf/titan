/// <reference types="bun" />
// The star of a trade: quick presses are saved in their order, and a save that
// was refused puts back its own star only.
import { afterAll, afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { ME_QUERY_KEY } from "@/lib/live/query-keys";
import { toast } from "@/lib/toast";

import {
	BOOKMARK_IDS_KEY,
	type Bookmarks,
	useBookmarks,
} from "./use-bookmarks";

const OLD = "65f000000000000000000001";
const FIRST = "65f000000000000000000002";
const SECOND = "65f000000000000000000003";

interface Sent {
	answer: (response: Response) => void;
	body: unknown;
	url: string;
}

const realFetch = globalThis.fetch;
const failed = spyOn(toast, "error");
let sent: Sent[] = [];

beforeEach(() => {
	sent = [];
	globalThis.fetch = ((url: unknown, init?: RequestInit) =>
		new Promise<Response>((answer) => {
			sent.push({
				answer,
				body: JSON.parse(String(init?.body)),
				url: String(url),
			});
		})) as unknown as typeof fetch;
});

afterEach(() => {
	globalThis.fetch = realFetch;
	failed.mockClear();
});

afterAll(() => {
	failed.mockRestore();
});

/** Lets a press or an answer do its work. */
const settle = () =>
	new Promise<void>((resolve) => {
		setTimeout(resolve, 5);
	});

/** A signed-in trader with one bookmark. */
function trader() {
	const client = new QueryClient();
	client.setQueryData(ME_QUERY_KEY, { user: { id: "me" } });
	client.setQueryData(BOOKMARK_IDS_KEY, { ids: [OLD] });
	/** What the page has in hand now. */
	const page = (): Bookmarks => {
		const got: Bookmarks[] = [];
		const Page = () => {
			got.push(useBookmarks());
			return null;
		};
		renderToStaticMarkup(
			createElement(QueryClientProvider, { client }, createElement(Page))
		);
		return got[0] as Bookmarks;
	};
	return {
		page,
		press: async (id: string) => {
			page().toggle(id);
			await settle();
		},
	};
}

test("a second press waits for the save of the first", async () => {
	const { page, press } = trader();
	await press(FIRST);
	expect(page().has(FIRST)).toBe(true);
	await press(FIRST);
	expect(page().has(FIRST)).toBe(false);
	expect(sent.map(({ body }) => body)).toEqual([{ bookmarked: true }]);

	sent[0]?.answer(Response.json({ bookmarked: true }));
	await settle();
	expect(page().has(FIRST)).toBe(false);
	expect(sent.map(({ body }) => body)).toEqual([
		{ bookmarked: true },
		{ bookmarked: false },
	]);
	sent[1]?.answer(Response.json({ bookmarked: false }));
	await settle();
	expect(page().has(FIRST)).toBe(false);
	expect(page().has(OLD)).toBe(true);
});

test("a refused save puts its own star back, not another one", async () => {
	const { page, press } = trader();
	await press(FIRST);
	await press(SECOND);
	sent[0]?.answer(
		Response.json(
			{ error: { code: "BOOKMARK_LIMIT", message: "Full" } },
			{ status: 409 }
		)
	);
	await settle();
	expect(failed).toHaveBeenCalledWith("Your bookmarks were not changed", {
		description: "Your bookmarks are full. Remove one first.",
	});
	expect(page().has(FIRST)).toBe(false);
	expect(page().has(SECOND)).toBe(true);

	expect(sent[1]?.url).toContain(SECOND);
	sent[1]?.answer(Response.json({ bookmarked: true }));
	await settle();
	expect(page().has(SECOND)).toBe(true);
	expect(page().has(OLD)).toBe(true);
});

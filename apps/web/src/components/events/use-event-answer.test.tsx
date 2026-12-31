/// <reference types="bun" />
// An answer given on an event's page is in the lists the viewer goes Back to,
// and one given in a list is on the event's page.
import { afterEach, expect, test } from "bun:test";
import type { EventItem, RsvpResponse } from "@hype/contracts/events";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";

import { EVENTS_LIVE_KEY, EVENTS_RANGE_KEY } from "@/lib/live/query-keys";

import { eventAnswerKey, useEventAnswer } from "./use-event-answer";

const ID = "65f000000000000000000001";
const RANGE_KEY = [...EVENTS_RANGE_KEY, "month"];
const TABLE_KEY = ["events", "table", "/api/events/participated", null, "list"];
const event = { id: ID, myRsvp: null } as EventItem;

const realFetch = globalThis.fetch;
afterEach(() => {
	globalThis.fetch = realFetch;
});

test("the cached lists change at once, and all of them are read again", async () => {
	const client = new QueryClient();
	client.setQueryData(EVENTS_LIVE_KEY, { live: [event], soon: [] });
	client.setQueryData(RANGE_KEY, { items: [event] });
	client.setQueryData(TABLE_KEY, { pageParams: [1], pages: [] });
	client.setQueryData(eventAnswerKey(ID), { seen: ["old"], state: null });
	globalThis.fetch = (() =>
		Promise.resolve(
			Response.json({ counts: { maybe: 0, no: 0, yes: 1 }, response: "yes" })
		)) as unknown as typeof fetch;

	const got: ReturnType<typeof useEventAnswer>[] = [];
	const saved: (RsvpResponse | null)[] = [];
	const Page = () => {
		got.push(useEventAnswer(ID, (response) => saved.push(response)));
		return null;
	};
	renderToStaticMarkup(
		<QueryClientProvider client={client}>
			<Page />
		</QueryClientProvider>
	);
	await got[0]?.mutateAsync("yes");

	expect(saved).toEqual(["yes"]);
	expect(client.getQueryData<unknown>(eventAnswerKey(ID))).toEqual({
		seen: ["old"],
		state: "yes",
	});
	expect(client.getQueryData<{ items: EventItem[] }>(RANGE_KEY)?.items).toEqual(
		[{ ...event, myRsvp: "yes" }]
	);
	for (const key of [EVENTS_LIVE_KEY, RANGE_KEY, TABLE_KEY]) {
		expect(client.getQueryState(key)?.isInvalidated).toBe(true);
	}
});

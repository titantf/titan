/// <reference types="bun" />

import { expect, test } from "bun:test";
import type { RsvpResponse } from "@hype/contracts/events";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
	AppRouterContext,
	type AppRouterInstance,
} from "next/dist/shared/lib/app-router-context.shared-runtime";
import { renderToStaticMarkup } from "react-dom/server";

import { RsvpButtons } from "./rsvp-buttons";
import { eventAnswerKey } from "./use-event-answer";
import { startsSoon } from "./utils";

const REMINDER = "We will remind you 30 minutes before it starts.";

const ID = "65f000000000000000000001";

const render = (
	initial: RsvpResponse | null,
	live: boolean,
	client = new QueryClient(),
	yes = 3,
	soon = false
) =>
	renderToStaticMarkup(
		<QueryClientProvider client={client}>
			<AppRouterContext.Provider value={{} as AppRouterInstance}>
				<RsvpButtons
					counts={{ maybe: 0, no: 0, yes }}
					eventId={ID}
					initial={initial}
					live={live}
					signedIn
					soon={soon}
				/>
			</AppRouterContext.Provider>
		</QueryClientProvider>
	);

test("a reminder is promised only before the event starts (#4452)", () => {
	expect(render("yes", false)).toContain(REMINDER);
	for (const answer of ["yes", "maybe"] as const) {
		const html = render(answer, true);
		expect(html).toContain("It is on now.");
		expect(html).not.toContain(REMINDER);
	}
	expect(render("no", true)).toContain("Changed your mind?");
});

test("no reminder 30 minutes before is promised when that has passed (#6443)", () => {
	for (const answer of ["yes", "maybe"] as const) {
		const html = render(answer, false, new QueryClient(), 3, true);
		expect(html).toContain("It starts in less than 30 minutes.");
		expect(html).not.toContain(REMINDER);
	}
	expect(render("no", false, new QueryClient(), 3, true)).toContain(
		"Changed your mind?"
	);

	const startAt = "2027-01-02T20:00:00.000Z";
	const at = (time: string) => Date.parse(`2027-01-02T${time}:00.000Z`);
	expect(startsSoon({ startAt }, at("19:30"))).toBe(false);
	expect(startsSoon({ startAt }, at("19:31"))).toBe(true);
	expect(startsSoon({ startAt }, at("20:00"))).toBe(false);
});

test("a page kept from before shows the answer given since, a new one its own", () => {
	const client = new QueryClient();
	client.setQueryData(eventAnswerKey(ID), {
		seen: ["null:3:0:0"],
		state: "yes",
	});
	expect(render(null, false, client)).toContain("You&#x27;re going");
	// Read again after the answer was taken back somewhere else.
	expect(render(null, false, client, 5)).not.toContain("You&#x27;re going");
});

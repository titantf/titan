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

const REMINDER = "We will remind you 30 minutes before it starts.";

const ID = "65f000000000000000000001";

const render = (
	initial: RsvpResponse | null,
	live: boolean,
	client = new QueryClient(),
	yes = 3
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

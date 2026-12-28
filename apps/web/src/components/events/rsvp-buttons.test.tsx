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

const REMINDER = "We will remind you 30 minutes before it starts.";

const render = (initial: RsvpResponse, live: boolean) =>
	renderToStaticMarkup(
		<QueryClientProvider client={new QueryClient()}>
			<AppRouterContext.Provider value={{} as AppRouterInstance}>
				<RsvpButtons
					eventId="65f000000000000000000001"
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

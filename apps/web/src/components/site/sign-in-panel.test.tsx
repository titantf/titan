/// <reference types="bun" />
// Every code the server sends to /login has a text of its own there, and a
// player another app sent is told what an emailed link does not do.
import { expect, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
	PathnameContext,
	SearchParamsContext,
} from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import { renderToStaticMarkup } from "react-dom/server";

import {
	SignInPanel,
	type SignInParams,
} from "@/components/site/sign-in-panel";
import { ME_QUERY_KEY } from "@/lib/live/query-keys";

const FALLBACK = "Sign-in failed. Please try again.";

function render(params: SignInParams) {
	const client = new QueryClient();
	client.setQueryData(ME_QUERY_KEY, null);
	return renderToStaticMarkup(
		<PathnameContext.Provider value="/login">
			<SearchParamsContext.Provider value={new URLSearchParams()}>
				<QueryClientProvider client={client}>
					<SignInPanel params={params} title={<h1>Sign in</h1>} />
				</QueryClientProvider>
			</SearchParamsContext.Provider>
		</PathnameContext.Provider>
	);
}

test("an old link from the game says to open the page again", () => {
	const html = render({ error: "motd_expired" });
	expect(html).toContain("Open the page again in the game");
	expect(html).not.toContain(FALLBACK);
});

test("too many sign-ins says to wait", () => {
	const html = render({ error: "too_many_sign_ins" });
	expect(html).toContain("Wait a minute, then try again.");
	expect(html).not.toContain(FALLBACK);
});

test("an unknown code keeps the general text", () => {
	expect(render({ error: "something_else" })).toContain(FALLBACK);
});

test("sent by another app: an emailed link does not go back to it", () => {
	const note = "go back to the app and sign in there again";
	const callbackURL = "/api/auth/oauth2/authorize?client_id=titan_1";
	expect(render({ callbackURL })).toContain(note);
	expect(render({ callbackURL: "/shop" })).not.toContain(note);
	expect(render({})).not.toContain(note);
});

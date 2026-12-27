/// <reference types="bun" />
// Every code the server sends to /login has a text of its own there.
import { expect, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
	PathnameContext,
	SearchParamsContext,
} from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import { renderToStaticMarkup } from "react-dom/server";

import { SignInPanel } from "@/components/site/sign-in-panel";
import { ME_QUERY_KEY } from "@/lib/live/query-keys";

const FALLBACK = "Sign-in failed. Please try again.";

function render(error: string) {
	const client = new QueryClient();
	client.setQueryData(ME_QUERY_KEY, null);
	return renderToStaticMarkup(
		<PathnameContext.Provider value="/login">
			<SearchParamsContext.Provider value={new URLSearchParams()}>
				<QueryClientProvider client={client}>
					<SignInPanel params={{ error }} title={<h1>Sign in</h1>} />
				</QueryClientProvider>
			</SearchParamsContext.Provider>
		</PathnameContext.Provider>
	);
}

test("an old link from the game says to open the page again", () => {
	const html = render("motd_expired");
	expect(html).toContain("Open the page again in the game");
	expect(html).not.toContain(FALLBACK);
});

test("too many sign-ins says to wait", () => {
	const html = render("too_many_sign_ins");
	expect(html).toContain("Wait a minute, then try again.");
	expect(html).not.toContain(FALLBACK);
});

test("an unknown code keeps the general text", () => {
	expect(render("something_else")).toContain(FALLBACK);
});

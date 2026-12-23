/// <reference types="bun" />
// In game a player is signed in (#1561): what needs the normal sign-in shows
// one "Continue with Steam" button, never an error with Retry, and no shared
// piece tells them to sign in.
import { describe, expect, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
	PathnameContext,
	SearchParamsContext,
} from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { QueryError } from "@/components/site/query-state";
import { SignInRequired } from "@/components/site/sign-in-required";
import { SteamSignInButton } from "@/components/site/steam-sign-in-button";
import { ApiError } from "@/lib/api-client";
import {
	FULL_SIGN_IN_LABEL,
	FULL_SIGN_IN_LINE,
	FullSignInError,
} from "@/lib/full-sign-in";
import { ME_QUERY_KEY } from "@/lib/live/query-keys";

const SIGN_IN = /sign in/i;
const HREF = /href="([^"]+)"/g;

/** `node` on /plus?tab=perks; `inGame` null is signed out. */
function render(node: ReactNode, inGame: boolean | null = null) {
	const client = new QueryClient();
	client.setQueryData(ME_QUERY_KEY, inGame === null ? null : { inGame });
	return renderToStaticMarkup(
		<PathnameContext.Provider value="/plus">
			<SearchParamsContext.Provider value={new URLSearchParams("tab=perks")}>
				<QueryClientProvider client={client}>{node}</QueryClientProvider>
			</SearchParamsContext.Provider>
		</PathnameContext.Provider>
	);
}

/** Where each link of the markup comes back to. */
const returnsTo = (html: string) =>
	[...html.matchAll(HREF)].map((match) => {
		const href = (match[1] ?? "").replaceAll("&amp;", "&");
		const url = new URL(href, "https://titan.tf");
		return url.searchParams.get("callbackURL");
	});

const noop = () => undefined;

describe("QueryError", () => {
	test("offers Continue with Steam for the in-game refusal", () => {
		const html = render(
			<QueryError error={new FullSignInError()} onRetry={noop} />,
			true
		);
		expect(html).toContain(FULL_SIGN_IN_LINE);
		expect(html).toContain(FULL_SIGN_IN_LABEL);
		expect(html).not.toContain("Retry");
		expect(returnsTo(html)).toEqual(["/plus?tab=perks"]);
	});

	test("keeps Retry for a real failure", () => {
		const html = render(
			<QueryError
				error={new ApiError(500, "INTERNAL_ERROR", "Broken")}
				onRetry={noop}
			/>,
			true
		);
		expect(html).toContain("Retry");
		expect(html).toContain("Broken");
		expect(html).not.toContain(FULL_SIGN_IN_LABEL);
	});
});

describe("a player signed in from the game", () => {
	test("sees Continue with Steam on every sign-in button", () => {
		const button = (
			<SteamSignInButton callbackURL="/me" label="Sign in to vote" />
		);
		const inGame = render(button, true);
		expect(inGame).toContain(FULL_SIGN_IN_LABEL);
		expect(inGame).not.toContain("Sign in to vote");
		expect(returnsTo(inGame)).toEqual(["/me"]);
		for (const other of [null, false]) {
			expect(render(button, other)).toContain("Sign in to vote");
		}
	});

	test("is never told to sign in by SignInRequired", () => {
		for (const variant of ["page", "bar"] as const) {
			const gate = (
				<SignInRequired
					callbackURL="/me"
					description="Sign in to post."
					title="Sign in required"
					variant={variant}
				/>
			);
			const text = render(gate, true).replaceAll(HREF, "");
			expect(text).toContain(FULL_SIGN_IN_LINE);
			expect(text).toContain(FULL_SIGN_IN_LABEL);
			expect(text.replaceAll(FULL_SIGN_IN_LINE, "")).not.toMatch(SIGN_IN);
			expect(render(gate)).toContain("Sign in to post.");
		}
	});
});

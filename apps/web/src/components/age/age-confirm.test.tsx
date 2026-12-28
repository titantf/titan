/// <reference types="bun" />
// The age question stands alone like the sign-in page: the logo, one card, a
// heading, and both answers.
import { describe, expect, mock, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
	AppRouterContext,
	type AppRouterInstance,
} from "next/dist/shared/lib/app-router-context.shared-runtime";
import { renderToStaticMarkup } from "react-dom/server";

mock.module("@/env", () => ({
	ENV: { NEXT_PUBLIC_APP_URL: "https://titan.tf" },
}));

const { AgeConfirm } = await import("./age-confirm");

const ASK_HEADING = /<h1[^>]*>Confirm your age<\/h1>/;
const BLOCKED_HEADING = /<h1[^>]*>You can&#x27;t use Titan<\/h1>/;

const noop = () => undefined;

const render = (restricted: boolean) =>
	renderToStaticMarkup(
		<AppRouterContext.Provider value={{} as AppRouterInstance}>
			<QueryClientProvider client={new QueryClient()}>
				<AgeConfirm
					answering={false}
					onAnswering={noop}
					onRestricted={noop}
					restricted={restricted}
				/>
			</QueryClientProvider>
		</AppRouterContext.Provider>
	);

describe("the age question", () => {
	test("is a page with a heading, the logo and both answers", () => {
		const html = render(false);
		expect(html).toStartWith("<main");
		expect(html).toMatch(ASK_HEADING);
		expect(html).toContain('aria-label="Titan home"');
		expect(html).toContain("Confirm I&#x27;m 16 or older");
		expect(html).toContain("I&#x27;m under 16");
		expect(html).toContain('href="/terms"');
	});

	test("says to a player under 16 that the account is kept", () => {
		const html = render(true);
		expect(html).toMatch(BLOCKED_HEADING);
		expect(html).toContain("everything in it are kept");
	});
});

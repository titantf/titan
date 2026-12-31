/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { ApiError } from "@/lib/api-client";
import { firstLoadError, QueryState } from "./query-state";

const FAILED = new Error("The site did not answer.");

const html = (query: { data?: string[]; error: unknown }) =>
	renderToStaticMarkup(
		<QueryState
			empty="Nothing here"
			error={firstLoadError(query)}
			errorTitle="Couldn't load the list"
			isEmpty={!query.data?.length}
			loading={false}
			onRetry={() => undefined}
			skeleton="Loading"
		>
			{query.data?.join(", ")}
		</QueryState>
	);

describe("a request that failed", () => {
	test("shows the error while there is nothing to show", () => {
		const page = html({ error: FAILED });
		expect(page).toContain("load the list");
		expect(page).toContain(FAILED.message);
		expect(page).toContain("Retry");
	});

	test("keeps the list that is already on screen", () => {
		expect(html({ data: ["one", "two"], error: FAILED })).toBe("one, two");
	});

	test("keeps an empty list that did load", () => {
		expect(html({ data: [], error: FAILED })).toBe("Nothing here");
	});

	test("says it in plain words when the answer was not the site's own", () => {
		const page = html({ error: new ApiError(502, "HTTP_502", "Bad Gateway") });
		expect(page).toContain("Something went wrong on our side.");
		expect(page).not.toContain("Bad Gateway");
	});

	test("says it when the player's network answered with its own page", () => {
		const text = "Your network answered with a web page.";
		const page = html({ error: new ApiError(502, "HTTP_WEB_PAGE", text) });
		expect(page).toContain(text);
		expect(page).not.toContain("on our side");
	});

	test("keeps the words of the site's own refusal", () => {
		const refusal = new ApiError(403, "FORBIDDEN", "Only for the owner.");
		expect(html({ error: refusal })).toContain("Only for the owner.");
	});
});

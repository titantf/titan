/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";

import { ApiError } from "@/lib/api-client";

import { TradeTrouble } from "./one-trade";

const said = (error: unknown) =>
	renderToStaticMarkup(
		<QueryClientProvider client={new QueryClient()}>
			<TradeTrouble error={error} onRetry={() => undefined} />
		</QueryClientProvider>
	);

describe("a shared trade that is not there", () => {
	test("a closed or unknown trade is gone, with nothing to retry", () => {
		const html = said(new ApiError(404, "NOT_FOUND", "Listing not found"));
		expect(html).toContain("This trade is gone");
		expect(html).not.toContain("Retry");
	});

	test("a failure can be tried again", () => {
		const html = said(new ApiError(503, "UNAVAILABLE", "Busy"));
		expect(html).toContain("load this trade");
		expect(html).toContain("Retry");
	});
});

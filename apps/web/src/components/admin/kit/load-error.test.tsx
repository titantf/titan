/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { ApiError } from "@/lib/api-client";
import { LoadError } from "./load-error";

const html = (error: unknown) =>
	renderToStaticMarkup(
		<LoadError
			error={error}
			onRetry={() => undefined}
			title="Could not load the players"
		/>
	);

describe("a staff list that did not load", () => {
	test("says it in plain words, with a way to try again", () => {
		const page = html(new ApiError(500, "HTTP_500", "Internal Server Error"));
		expect(page).toContain("Could not load the players");
		expect(page).toContain("Something went wrong on our side.");
		expect(page).toContain("Retry");
		expect(page).not.toContain("Internal Server Error");
	});

	test("keeps the words of the site's own refusal", () => {
		const refusal = new ApiError(403, "FORBIDDEN", "Only for the owner.");
		expect(html(refusal)).toContain("Only for the owner.");
	});
});

/// <reference types="bun" />
// The vote on a mission that staff removed stays, without the mission: its page
// says so, and does not offer to load the mission again.
import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { ApiError } from "@/lib/api-client";
import { PreviewWaiting } from "./preview-waiting";

const html = (error: Error | null) =>
	renderToStaticMarkup(
		<PreviewWaiting query={{ error, refetch: () => undefined }} />
	);

test("something that was removed is no failed load", () => {
	const page = html(
		new ApiError(404, "NOT_FOUND", "Mission submission not found")
	);
	expect(page).toContain("It does not exist any more");
	expect(page).not.toContain("Couldn");
	expect(page).not.toContain("Retry");
});

test("a failed load says so, with a way to try again", () => {
	const page = html(new ApiError(500, "HTTP_500", "Internal Server Error"));
	expect(page).toContain("load the preview");
	expect(page).toContain("Retry");
});

test("nothing is said while it loads", () => {
	expect(html(null)).not.toContain("Retry");
	expect(html(null)).not.toContain("It does not exist any more");
});

/// <reference types="bun" />
// "Your votes" says in words that a vote has no end date, not with a dash.
import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { VoteEnd } from "./my-votes";

test("a vote without an end date never expires", () => {
	expect(renderToStaticMarkup(<VoteEnd endsAt={null} />)).toBe("Never");
});

test("a vote with an end date shows it", () => {
	expect(
		renderToStaticMarkup(<VoteEnd endsAt="2026-12-20T12:00:00.000Z" />)
	).toContain("Dec 20, 2026");
});

/// <reference types="bun" />
// "Your votes" says in words that a vote has no end date, not with a dash, and
// links only to votes the player can open.
import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { VoteEnd, VoteRows } from "./my-votes";
import type { MyVote } from "./types";

test("a vote without an end date never expires", () => {
	expect(renderToStaticMarkup(<VoteEnd endsAt={null} />)).toBe("Never");
});

test("a vote with an end date shows it, in UTC until the viewer's zone is known", () => {
	const html = renderToStaticMarkup(
		<VoteEnd endsAt="2026-12-20T23:30:00.000Z" />
	);
	expect(html).toContain("Dec 20, 2026");
	expect(html).toContain("UTC");
});

const VOTE: MyVote = {
	createdAt: "2026-11-20T12:00:00.000Z",
	deleted: false,
	endsAt: null,
	id: "v1",
	result: "pending",
	tags: [],
	title: "Best map?",
	views: 3,
};
const draw = (deleted: boolean, staff: boolean) =>
	renderToStaticMarkup(
		<VoteRows staff={staff} votes={[{ ...VOTE, deleted }]} />
	);

test("a deleted vote has no link to a page its maker cannot open", () => {
	const html = draw(true, false);
	expect(html).toContain("Best map?");
	expect(html).toContain("Deleted");
	expect(html).not.toContain("/forum/votes/v1");
});

test("a vote its maker can open has its link and its edit button", () => {
	for (const html of [draw(false, false), draw(true, true)]) {
		expect(html).toContain('href="/forum/votes/v1"');
		expect(html).toContain('href="/forum/votes/v1/edit"');
	}
});

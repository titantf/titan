/// <reference types="bun" />
// A long vote has two columns on a desktop. On a phone they are one, so the
// ballot must come before the comments in the page.
import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { VoteColumns } from "./vote-columns";

const ORDER = /question.*ballot.*comments/;
const BESIDE = /lg:col-start-2[^>]*>ballot/;

const page = (wide: boolean) =>
	renderToStaticMarkup(
		<VoteColumns
			ballot="ballot"
			details="question"
			discussion="comments"
			wide={wide}
		/>
	);

test("the ballot comes before the comments in every vote", () => {
	expect(page(true)).toMatch(ORDER);
	expect(page(false)).toMatch(ORDER);
});

test("only a long vote has the ballot in a second column", () => {
	expect(page(true)).toMatch(BESIDE);
	expect(page(false)).not.toMatch(BESIDE);
});

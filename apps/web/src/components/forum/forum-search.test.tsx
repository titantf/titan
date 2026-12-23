/// <reference types="bun" />
// The forum's Search box (#1234). Its filter menus put text inputs of their
// own in the form, and a browser then sends the form on Enter only when it
// has a submit button.
import { describe, expect, test } from "bun:test";
import {
	AppRouterContext,
	type AppRouterInstance,
} from "next/dist/shared/lib/app-router-context.shared-runtime";
import { renderToStaticMarkup } from "react-dom/server";

import { ForumSearch } from "./forum-search";

const SUBMIT_BUTTON = /<button[^>]*type="submit"[^>]*>Search<\/button>/;

const render = (initial: string) =>
	renderToStaticMarkup(
		<AppRouterContext.Provider value={{} as AppRouterInstance}>
			<ForumSearch
				categories={[]}
				category={null}
				filters={{ date: "any", sort: "relevance" }}
				initial={initial}
			/>
		</AppRouterContext.Provider>
	);

describe("ForumSearch", () => {
	test("has a submit button, so Enter searches", () => {
		const button = render("servers").match(SUBMIT_BUTTON)?.[0];
		expect(button).toBeDefined();
		expect(button).not.toContain('aria-disabled="true"');
	});

	test("turns the button off while the term is too short", () => {
		expect(render("abc").match(SUBMIT_BUTTON)?.[0]).toContain(
			'aria-disabled="true"'
		);
	});
});

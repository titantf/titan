/// <reference types="bun" />
// The support tabs do not fit on a tablet or a phone: the bar has the More
// button that holds the rest, and every tab stays a link in the page.
import { expect, test } from "bun:test";
import { PathnameContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import { renderToStaticMarkup } from "react-dom/server";

import { SupportTabs } from "./support-tabs";

const LINK = /<a [^>]*>/g;
const MORE = /<button [^>]*data-more-tabs=""[^>]*>More</;

test("the support tabs have a More button beside all eight links", () => {
	const html = renderToStaticMarkup(
		<PathnameContext.Provider value="/support/topics">
			<SupportTabs />
		</PathnameContext.Provider>
	);
	expect(html.match(LINK)).toHaveLength(8);
	expect(html).toMatch(MORE);
});

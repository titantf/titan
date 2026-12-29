/// <reference types="bun" />
// The way back above a page title is 32px high: a finger gets 44px of it.
import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { TAP_TALL } from "@/lib/tap-area";

import { BackButton, BackLink } from "./back-link";

test.each([
	[
		"link",
		<BackLink href="/forum" key="link">
			Forum
		</BackLink>,
	],
	[
		"button",
		<BackButton key="button" onClick={() => undefined}>
			Forum
		</BackButton>,
	],
])("the back %s has a tall tap area", (_, back) => {
	const html = renderToStaticMarkup(back);
	for (const name of TAP_TALL.split(" ")) {
		expect(html).toContain(name);
	}
});

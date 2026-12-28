/// <reference types="bun" />
// With many items on one side, the other side stood in the middle of the long
// one, with an empty space above it.
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { OfferSides } from "./offer-sides";

const ROW_CLASS = /^<div class="([^"]*)"/;

const html = renderToStaticMarkup(
	<OfferSides mine={<p>my side</p>} theirs={<p>their side</p>} />
);

describe("OfferSides", () => {
	test("both sides start at the top, however long the other one is", () => {
		const classes = ROW_CLASS.exec(html)?.[1]?.split(" ") ?? [];
		expect(classes).toContain("items-stretch");
		expect(classes.filter((name) => name.includes("items-"))).toHaveLength(1);
	});

	test("your side comes first", () => {
		expect(html.indexOf("my side")).toBeGreaterThan(-1);
		expect(html.indexOf("their side")).toBeGreaterThan(html.indexOf("my side"));
	});
});

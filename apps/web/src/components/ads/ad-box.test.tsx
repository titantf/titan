/// <reference types="bun" />

// The box of a website ad (titantf/titan#953): labelled, and its full size is
// in the first HTML, so the page never moves when the ad arrives.
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { AdBox } from "./ad-box";

describe("AdBox", () => {
	const html = renderToStaticMarkup(
		<AdBox id="titan-updates" network={{ kind: "nitro", siteId: "1234" }} />
	);

	test("says that it is an ad", () => {
		expect(html).toContain('aria-label="Advertisement"');
		expect(html).toContain(">Advertisement</span>");
	});

	test("keeps the ad's space free from the start", () => {
		expect(html).toContain('id="titan-updates"');
		expect(html).toContain("height:250px");
		expect(html).toContain("width:300px");
	});

	test("has no network script in the page's HTML", () => {
		expect(html).not.toContain("<script");
		expect(html).not.toContain("nitropay");
	});
});

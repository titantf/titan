/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { NoOffers } from "./no-offers";

describe("an empty box of trade offers says what fills that box", () => {
	test("received: your trade URL, with the way to it", () => {
		const html = renderToStaticMarkup(<NoOffers box="received" />);
		expect(html).toContain("Share your trade URL");
		expect(html).toContain('href="/trading/url"');
	});

	test("sent: a new offer, not your own trade URL", () => {
		const html = renderToStaticMarkup(<NoOffers box="sent" />);
		expect(html).toContain('href="/trading/new"');
		expect(html).not.toContain("Share your trade URL");
	});

	test("history: nothing to press", () => {
		const html = renderToStaticMarkup(<NoOffers box="history" />);
		expect(html).not.toContain("Share your trade URL");
		expect(html).not.toContain("href=");
	});
});

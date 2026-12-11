/// <reference types="bun" />

// The Renown card's server markup: copy, link, new tab, dismiss button.
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { RENOWN_PROMO_COPY } from "./renown-promo";
import { RenownPromoCard } from "./renown-promo-card";

const LINK =
	/<a href="https:\/\/renown\.tf\/\?utm_source=titan&amp;utm_medium=banner&amp;utm_campaign=sister-community" rel="noopener" target="_blank">/u;

describe("RenownPromoCard", () => {
	test("renders the copy and opens Renown in a new tab", () => {
		const html = renderToStaticMarkup(<RenownPromoCard />);
		expect(html).toContain('aria-label="Sister community: Renown"');
		expect(html).toContain(">Looking for PvE? Play Renown</h2>");
		expect(html).toContain(RENOWN_PROMO_COPY.body.replace("'", "&#x27;"));
		expect(html).toMatch(LINK);
		expect(html).toContain("(opens in a new tab)");
		// The CTA paragraph gets the card's button style (.site-alert-message).
		expect(html).toContain('<p data-cta="true">');
		// No dismiss button without a handler (the admin preview).
		expect(html).not.toContain('aria-label="Dismiss"');
	});

	test("has a dismiss button when it can be closed", () => {
		const html = renderToStaticMarkup(
			<RenownPromoCard onDismiss={() => undefined} />
		);
		expect(html).toContain('aria-label="Dismiss"');
	});
});

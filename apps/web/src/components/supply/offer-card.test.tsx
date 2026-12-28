/// <reference types="bun" />
// Offers that share their first words ("Oneshot OST - ...") read the same
// once the name is cut, so a card shows the whole name at every size.
import { expect, test } from "bun:test";
import type { SupplyOffer } from "@hype/contracts/supply";

import { renderWithSwitches } from "@/lib/testing/render-with-switches";

import { OfferCard } from "./offer-card";

const NOW = "2026-12-01T12:00:00.000Z";
const TITLE = "Dispenser Music: Oneshot OST - Niko and the World Machine";

const OFFER: SupplyOffer = {
	bought: 0,
	compareAtPrice: null,
	currency: "credits",
	deliveryHours: 24,
	endsAt: null,
	exclusive: false,
	id: "a1",
	items: [],
	limitPeriod: "offer",
	perPlayerLimit: null,
	pitch: "",
	price: 2500,
	rotation: null,
	soldOutAt: null,
	sort: 0,
	startsAt: NOW,
	state: "live",
	stock: null,
	title: TITLE,
};

const HEADING = /<h3 class="([^"]*)">([^<]*)<\/h3>/;

for (const compact of [true, false]) {
	test(`the whole name is on a ${compact ? "small" : "large"} card`, () => {
		const html = renderWithSwitches(
			<OfferCard
				compact={compact}
				offer={OFFER}
				onOrder={() => undefined}
				serverNow={NOW}
			/>,
			null
		);
		const [, classes = "", text = ""] = html.match(HEADING) ?? [];
		expect(text).toBe(TITLE);
		expect(classes).toContain("wrap-anywhere");
		expect(classes).not.toContain("line-clamp");
		expect(classes).not.toContain("truncate");
	});
}

/// <reference types="bun" />
// Offers that share their first words ("Oneshot OST - ...") read the same
// once the name is cut: the shop's front page and the order window show it
// whole, as the Supply Store's own cards do.
import { expect, test } from "bun:test";
import type { SupplyOffer } from "@hype/contracts/supply";

import { OrderLines } from "@/components/supply/buy-dialog-view";
import { renderWithSwitches } from "@/lib/testing/render-with-switches";

import { DropShelf } from "./drop-shelf";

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
const LINE = /<span class="([^"]*)">2 × /;

const expectWhole = (classes: string) => {
	expect(classes).toContain("wrap-anywhere");
	expect(classes).not.toContain("line-clamp");
	expect(classes).not.toContain("truncate");
};

test("the whole name is on a daily drop tile", () => {
	const html = renderWithSwitches(
		<DropShelf
			offers={[OFFER]}
			onExpire={() => undefined}
			onOrder={() => undefined}
			page={{ now: NOW }}
		/>,
		null
	);
	const [, classes = "", text = ""] = html.match(HEADING) ?? [];
	expect(text).toBe(TITLE);
	expectWhole(classes);
});

test("the whole name is in the order window", () => {
	const html = renderWithSwitches(
		<OrderLines
			offer={{
				items: [
					{
						id: "i1",
						image: "",
						name: TITLE,
						quality: "Rare",
						quantity: 2,
						type: "Dispenser Music",
					},
				],
			}}
		/>,
		null
	);
	expect(html).toContain(TITLE);
	expectWhole(html.match(LINE)?.[1] ?? "");
});

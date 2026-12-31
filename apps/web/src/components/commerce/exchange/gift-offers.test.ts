/// <reference types="bun" />
import { expect, test } from "bun:test";

import { SAMPLE_GIFT_OFFERS } from "./exchange-sample";
import { splitOffers } from "./gift-offers";

const { received, sent } = SAMPLE_GIFT_OFFERS;

test("both boxes read to their end: these are all the offers", () => {
	expect(splitOffers({ received, sent }).more).toBe(false);
});

test("a box with a further page is not all of the offers", () => {
	const further = { ...received, nextCursor: "next" };
	expect(splitOffers({ received: further, sent }).more).toBe(true);
	expect(
		splitOffers({ received, sent: { ...sent, nextCursor: "next" } }).more
	).toBe(true);
});

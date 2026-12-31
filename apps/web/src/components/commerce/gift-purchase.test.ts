/// <reference types="bun" />
// Signing in to buy closed the gift and forgot the friend (#6065).
import { describe, expect, test } from "bun:test";

import { giftSignInPath } from "./gift-purchase";

const GIFT = { id: "65f000000000000000000001" };
const FRIEND = "76561190000000001";

describe("signing in to buy a gift comes back to", () => {
	test("the gift", () => {
		expect(giftSignInPath(GIFT)).toBe(`/gifts?item=${GIFT.id}`);
	});

	test("the gift and the player of a birthday link", () => {
		expect(giftSignInPath(GIFT, { occasion: "birthday", to: FRIEND })).toBe(
			`/gifts?item=${GIFT.id}&to=${FRIEND}&occasion=birthday`
		);
	});
});

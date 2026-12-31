/// <reference types="bun" />
// Signed out, "Sign in to buy" was a dead button (#5414).
import { expect, test } from "bun:test";

import { renderWithSwitches } from "@/lib/testing/render-with-switches";

import { RealMoneyGiftCard } from "./real-money-gift-card";

const SIGN_IN =
	/<a [^>]*href="[^"]*sign-in[^"]*gifts[^"]*"[^>]*>Sign in to buy/;

test("signed out, the gift card's button signs in and comes back", () => {
	expect(renderWithSwitches(<RealMoneyGiftCard />, null)).toMatch(SIGN_IN);
});

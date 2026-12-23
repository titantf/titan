/// <reference types="bun" />
import { expect, test } from "bun:test";

import { rewardBadge } from "./reward-badge";

const item = (quantity: number) => ({ quantity, type: "Case" });
const amount = (quantity: number) => ({ quantity, type: "Display" });

test("an item's picture says how many it gives, a single item says nothing", () => {
	expect(rewardBadge(item(3))).toBe("x3");
	expect(rewardBadge(item(10_000))).toBe("x10K");
	expect(rewardBadge(item(1))).toBeNull();
	expect(rewardBadge(item(0))).toBeNull();
});

test("XP, Gems and Credits have no badge: the words beside them say it", () => {
	expect(rewardBadge(amount(1000))).toBeNull();
	expect(rewardBadge(amount(2))).toBeNull();
});

test("a picture without words keeps the number of an amount", () => {
	expect(rewardBadge(amount(1000), true)).toBe("x1,000");
	expect(rewardBadge(amount(500), true)).toBe("x500");
	expect(rewardBadge(amount(1), true)).toBeNull();
});

/// <reference types="bun" />
// In the launcher the payment opens in the browser and the page stays. The
// next purchase of the same number then opened the old payment page (#6159).
import { afterEach, beforeEach, expect, jest, test } from "bun:test";

import { createAttemptKeys } from "@/lib/attempt-keys";

import { LEAVE_MS, leaveForPayment } from "./leave-for-payment";

beforeEach(() => {
	jest.useFakeTimers();
});
afterEach(() => {
	jest.useRealTimers();
});

test("a page that stayed starts a new purchase, a double press does not", () => {
	const opened: string[] = [];
	const attempts = createAttemptKeys();
	const first = attempts.keyFor("tf2:key:2");
	leaveForPayment(
		"https://pay.example/1",
		() => attempts.done("tf2:key:2"),
		(url) => opened.push(url)
	);
	expect(opened).toEqual(["https://pay.example/1"]);
	jest.advanceTimersByTime(LEAVE_MS - 1);
	expect(attempts.keyFor("tf2:key:2")).toBe(first);
	jest.advanceTimersByTime(1);
	expect(attempts.keyFor("tf2:key:2")).not.toBe(first);
});

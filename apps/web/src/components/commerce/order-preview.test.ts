/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { previewReady } from "./order-preview";

const data = { orderIds: ["a"] };

describe("confirming an order action (#4258)", () => {
	test("waits until the affected orders are loaded", () => {
		const first = { data: undefined, failed: false, loading: true };
		expect(previewReady(first)).toBe(false);
		expect(previewReady({ data, failed: false, loading: true })).toBe(false);
		expect(previewReady({ data, failed: false, loading: false })).toBe(true);
	});

	test("stays closed when loading failed or no order is left", () => {
		expect(previewReady({ data, failed: true, loading: false })).toBe(false);
		const none = { orderIds: [] };
		expect(previewReady({ data: none, failed: false, loading: false })).toBe(
			false
		);
	});
});

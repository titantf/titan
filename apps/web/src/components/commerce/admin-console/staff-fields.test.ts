/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import type { FieldSpec } from "./staff-fields";
import { buildBody, parseCents, parseWhole, toWire } from "./staff-fields";

describe("staff console fields", () => {
	test("whole numbers only, spaces trimmed", () => {
		expect(parseWhole(" 12 ")).toBe(12);
		expect(parseWhole("0")).toBe(0);
		expect(parseWhole("1.5")).toBeUndefined();
		expect(parseWhole("-1")).toBeUndefined();
		expect(parseWhole("")).toBeUndefined();
	});

	test("dollars become cents; a bare 0 is allowed, other zero amounts are not", () => {
		expect(parseCents("2.29")).toBe(229);
		expect(parseCents(" 10 ")).toBe(1000);
		expect(parseCents("0")).toBe(0);
		expect(parseCents("0.00")).toBeUndefined();
		expect(parseCents("abc")).toBeUndefined();
	});

	test("text is trimmed and sent as typed", () => {
		expect(toWire("text", "  SUMMER  ")).toBe("SUMMER");
		expect(toWire("integer", "3")).toBe(3);
		expect(toWire("dollars", "1.50")).toBe(150);
	});

	test("the body merges extra values and names the first invalid field", () => {
		const fields: FieldSpec[] = [
			{ label: "Steam ID", name: "steamId" },
			{ kind: "integer", label: "Gems", name: "amount" },
		];
		expect(
			buildBody(
				fields,
				{ amount: "400", steamId: " 7656 " },
				{ giveaway: true }
			)
		).toEqual({ body: { amount: 400, giveaway: true, steamId: "7656" } });
		expect(buildBody(fields, { amount: "lots", steamId: "1" })).toEqual({
			invalid: "Gems",
		});
		expect(buildBody(fields, {})).toEqual({ invalid: "Gems" });
	});
});

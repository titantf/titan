import { describe, expect, test } from "bun:test";

import { placeOfHost, serverPlaceCode } from "./server-places";

describe("placeOfHost", () => {
	test("names the place of a known datacenter, in any case", () => {
		expect(placeOfHost("eastus")).toBe("US");
		expect(placeOfHost(" GermanyWestCentral ")).toBe("DE");
		expect(placeOfHost("eastasia")).toBe("HK");
		expect(placeOfHost("malaysiawest")).toBe("MY");
		expect(placeOfHost("fsn1")).toBe("DE");
	});

	test("is empty for an unknown datacenter", () => {
		expect(placeOfHost("canadacentral")).toBe("");
		expect(placeOfHost("constructor")).toBe("");
		expect(placeOfHost("")).toBe("");
	});

	test("names every US datacenter US, never a state (VA is Vatican City, #1197)", () => {
		expect(placeOfHost("westus")).toBe("US");
		expect(placeOfHost("hil")).toBe("US");
		expect(placeOfHost("ash")).toBe("US");
		expect(placeOfHost("eastus2")).toBe("US");
	});
});

describe("serverPlaceCode", () => {
	test("is the registry country code when it is one", () => {
		expect(serverPlaceCode({ countryId: "US", region: "US" })).toBe("US");
		expect(serverPlaceCode({ countryId: "de", region: "EU" })).toBe("DE");
		expect(serverPlaceCode({ countryId: " HK ", region: "HK" })).toBe("HK");
	});

	test("reads a legacy US state code on a US server as US (#1197)", () => {
		expect(serverPlaceCode({ countryId: "VA", region: "US" })).toBe("US");
		expect(serverPlaceCode({ countryId: "tx", region: "us" })).toBe("US");
		expect(serverPlaceCode({ countryId: "VA", region: "EU" })).toBe("VA");
	});

	test("falls back to the region", () => {
		expect(serverPlaceCode({ countryId: "", region: "US" })).toBe("US");
		expect(serverPlaceCode({ countryId: "Singapore", region: "SEA" })).toBe(
			"SEA"
		);
		expect(serverPlaceCode({ countryId: null, region: "eu" })).toBe("EU");
		expect(serverPlaceCode({ countryId: "", region: "" })).toBe("");
		expect(serverPlaceCode({})).toBe("");
	});
});

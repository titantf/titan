/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { serverTitle } from "./types";

const place = {
	address: "192.0.2.1:27015",
	countryId: "HK",
	flagId: "",
	name: "titan.tf HK 2 | MvM",
	region: "HK",
};

describe("serverTitle", () => {
	test("puts the number before the name", () => {
		expect(
			serverTitle({ address: place.address, id: "1", label: "3", place })
		).toBe("3 titan.tf HK 2 | MvM");
	});

	test("is the name alone for a server without a number", () => {
		expect(
			serverTitle({ address: place.address, id: "1", label: "", place })
		).toBe("titan.tf HK 2 | MvM");
	});
});

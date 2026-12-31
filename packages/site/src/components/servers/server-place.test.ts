/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { flagFile } from "@/lib/flags";

import { countryLabel, serverFlag, serverPlace } from "./server-place";

describe("the flag of a server", () => {
	test("is that of its country", () => {
		expect(flagFile(serverFlag({ countryId: "MY", flagId: "my" }))).toBe("my");
		expect(flagFile(serverFlag({ countryId: " hk " }))).toBe("hk");
		expect(flagFile(serverFlag({ countryId: "UK", flagId: "" }))).toBe("gb");
	});

	test("of a server in Virginia is the US flag, never Vatican City", () => {
		for (const server of [
			{ countryId: "US", flagId: "us" },
			{ countryId: "VA", flagId: "va" },
			{ countryId: "VA" },
		]) {
			expect(flagFile(serverFlag(server))).toBe("us");
		}
	});
});

describe("the place in words", () => {
	test("is the city and its country", () => {
		expect(serverPlace({ countryId: "MY" })).toBe("Kuala Lumpur, Malaysia");
		expect(serverPlace({ countryId: "VA" })).toBe("Virginia, United States");
		expect(serverPlace({ countryId: "UK" })).toBe("London, United Kingdom");
	});

	test("says a place that is its own country once", () => {
		expect(serverPlace({ countryId: "HK" })).toBe("Hong Kong");
		expect(serverPlace({ countryId: "DE" })).toBe("Germany");
		expect(serverPlace({ countryId: "SG" })).toBe("Singapore");
	});

	test("without a known city it is the country, else the code", () => {
		expect(serverPlace({ countryId: "NO" })).toBe("Norway");
		expect(serverPlace({ countryId: "EU2" })).toBe("EU2");
		expect(countryLabel("")).toBe("");
	});
});

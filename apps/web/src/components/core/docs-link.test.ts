/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { docsBaseUrl } from "./docs-link";

describe("docsBaseUrl", () => {
	test("strips the trailing slash", () => {
		expect(docsBaseUrl("https://docs.example.com/")).toBe(
			"https://docs.example.com"
		);
	});

	test("does not throw when the env value is missing (next dev client)", () => {
		expect(docsBaseUrl(undefined)).toBe("http://localhost:4000");
		expect(docsBaseUrl("")).toBe("http://localhost:4000");
	});
});

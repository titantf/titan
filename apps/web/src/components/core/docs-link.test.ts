/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { API_REFERENCE_URL, DOCS_URL, docsBaseUrl, docsUrl } from "./docs-link";

describe("docs links", () => {
	test("the docs are a path on this site", () => {
		expect(DOCS_URL).toBe("/docs");
	});

	test("docsUrl joins a page path with or without a leading slash", () => {
		expect(docsUrl("rules")).toBe("/docs/rules");
		expect(docsUrl("/help/apps#titan-desktop")).toBe(
			"/docs/help/apps#titan-desktop"
		);
	});
});

describe("the API reference on the docs app", () => {
	test("docsBaseUrl strips the trailing slash", () => {
		expect(docsBaseUrl("https://docs.example.com/")).toBe(
			"https://docs.example.com"
		);
	});

	test("does not throw when the env value is missing (next dev client)", () => {
		expect(docsBaseUrl(undefined)).toBe("http://localhost:4000");
		expect(docsBaseUrl("")).toBe("http://localhost:4000");
	});

	test("the reference is the docs app's /docs/api", () => {
		expect(API_REFERENCE_URL.endsWith("/docs/api")).toBe(true);
	});
});

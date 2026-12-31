import { describe, expect, test } from "bun:test";

import { cssUrl } from "./css-url";

describe("a picture address in CSS", () => {
	test("keeps what is already escaped", () => {
		expect(cssUrl("https://x.test/my%20banner.png")).toBe(
			'url("https://x.test/my%20banner.png")'
		);
		expect(cssUrl("https://x.test/a.png?imcolor=%23000000")).toBe(
			'url("https://x.test/a.png?imcolor=%23000000")'
		);
		expect(cssUrl("https://x.test/100%25.png")).toBe(
			'url("https://x.test/100%25.png")'
		);
	});

	test("escapes what would end the address", () => {
		expect(cssUrl('/a b"c\\d.png')).toBe('url("/a%20b%22c%5Cd.png")');
	});
});

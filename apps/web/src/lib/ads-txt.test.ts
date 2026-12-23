/// <reference types="bun" />

// /ads.txt (titantf/titan#953): the configured lines, or no such file.
import { describe, expect, test } from "bun:test";

import { adsTxt, adsTxtResponse } from "./ads-txt";

const FIRST = "example.com, 1234, DIRECT";
const SECOND = "example.org, 5678, RESELLER, abcdef";

describe("ads.txt", () => {
	test("does not exist while no lines are set", async () => {
		for (const env of [{}, { ADS_TXT: "" }, { ADS_TXT: " \\n \n " }]) {
			expect(adsTxt(env)).toBeNull();
		}
		const response = adsTxtResponse(null);
		expect(response.status).toBe(404);
		expect(response.headers.get("cache-control")).toContain("no-store");
		expect(await response.text()).not.toContain("DIRECT");
	});

	test("has each line on its own, however the setting breaks them", () => {
		const text = `${FIRST}\n${SECOND}\n`;
		for (const ADS_TXT of [
			`${FIRST}\n${SECOND}`,
			`${FIRST}\r\n\r\n  ${SECOND}\r\n`,
			`${FIRST}\\n${SECOND}\\n`,
		]) {
			expect(adsTxt({ ADS_TXT })).toBe(text);
		}
	});

	test("the running container's setting wins over the build's", () => {
		expect(adsTxt({ ADS_TXT: "" }, { ADS_TXT: FIRST })).toBe(`${FIRST}\n`);
		expect(adsTxt({ ADS_TXT: FIRST }, { ADS_TXT: "" })).toBeNull();
	});

	test("is served as plain text", async () => {
		const response = adsTxtResponse(`${FIRST}\n`);
		expect(response.status).toBe(200);
		expect(response.headers.get("content-type")).toBe(
			"text/plain; charset=utf-8"
		);
		expect(await response.text()).toBe(`${FIRST}\n`);
	});
});

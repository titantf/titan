import { describe, expect, it } from "bun:test";

import { GET } from "../app/.well-known/security.txt/route";
import { SECURITY_CONTACT, securityTxt } from "./security-txt";

const EXPIRES_LINE = /^Expires: (?<expires>.+)$/mu;
const CANONICAL_LINE = /^Canonical: .+\/\.well-known\/security\.txt$/mu;

describe("securityTxt", () => {
	it("names the SECURITY.md contact and expires a year later", () => {
		const body = securityTxt({
			canonicalUrl: "https://docs.example.com/.well-known/security.txt",
			now: new Date("2026-12-04T00:00:00Z"),
		});
		expect(body).toBe(
			[
				`Contact: ${SECURITY_CONTACT}`,
				"Expires: 2027-12-04T00:00:00.000Z",
				"Preferred-Languages: en",
				"Canonical: https://docs.example.com/.well-known/security.txt",
				"",
			].join("\n")
		);
	});
});

describe("GET /.well-known/security.txt", () => {
	it("serves the file as plain text with a future Expires", async () => {
		const response = GET();
		expect(response.status).toBe(200);
		expect(response.headers.get("content-type")).toBe(
			"text/plain; charset=utf-8"
		);
		const body = await response.text();
		expect(body).toContain(`Contact: ${SECURITY_CONTACT}\n`);
		const expires = body.match(EXPIRES_LINE)?.[1];
		expect(new Date(expires ?? "").getTime()).toBeGreaterThan(Date.now());
		expect(body).toMatch(CANONICAL_LINE);
	});
});

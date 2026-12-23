/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import {
	chatSponsorValueIn,
	closedSponsorIds,
	closeSponsorCookie,
	openSponsorLine,
} from "./chat-sponsor";

const idOf = (n: number) => n.toString(16).padStart(24, "0");
const line = {
	href: "https://example.com",
	id: idOf(1),
	sponsor: "Example",
	text: "Example text.",
};

describe("closed sponsor lines", () => {
	test("a closed line stays closed, another one shows", () => {
		const cookie = closeSponsorCookie(line.id);
		expect(cookie).toBe(
			`titan-chat-sponsor=${line.id}; path=/; max-age=31536000; samesite=lax`
		);
		const value = chatSponsorValueIn(`titan-nav=1~x; ${cookie}`);
		expect(value).toBe(line.id);
		expect(openSponsorLine(line, value)).toBeNull();
		expect(openSponsorLine({ ...line, id: idOf(2) }, value)?.id).toBe(idOf(2));
	});

	test("shows the line without a cookie, and nothing without a line", () => {
		expect(openSponsorLine(line, undefined)).toBe(line);
		expect(openSponsorLine(null, undefined)).toBeNull();
		expect(chatSponsorValueIn("old-titan-chat-sponsor=1")).toBeUndefined();
	});

	test("keeps the last ten and drops anything that is no id", () => {
		let value = "x.<script>";
		for (let n = 1; n <= 12; n += 1) {
			value = chatSponsorValueIn(closeSponsorCookie(idOf(n), value)) ?? "";
		}
		expect(closedSponsorIds(value)).toEqual(
			Array.from({ length: 10 }, (_, i) => idOf(i + 3))
		);
	});
});

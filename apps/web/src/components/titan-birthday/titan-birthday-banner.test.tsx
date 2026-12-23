/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { TitanBirthdayBanner } from "@/components/titan-birthday/titan-birthday-banner";
import { renderWithSwitches } from "@/lib/testing/render-with-switches";
import {
	parseTitanBirthdayPreview,
	TITAN_BIRTHDAY_AUTO,
	titanBirthdayPreviewNow,
} from "@/lib/titan-birthday-preview";

const utc = (iso: string) => new Date(`${iso}Z`).getTime();
const banner = (now: number) =>
	renderToStaticMarkup(<TitanBirthdayBanner now={now} />);

describe("Titan birthday banner: 10 Nov 2027 00:00 UTC to 17 Nov 00:00 UTC", () => {
	test("hidden before the switch, today included", () => {
		expect(banner(utc("2027-11-09T23:59:59.999"))).toBe("");
		expect(banner(utc("2026-12-22T12:00:00"))).toBe("");
		expect(banner(utc("2026-11-10T12:00:00"))).toBe("");
	});

	test("on from 10 Nov 2027 00:00 UTC: Titan turns 12, the 2027 hat", () => {
		const html = banner(utc("2027-11-10T00:00:00"));
		expect(html).toContain("Titan turns");
		expect(html).toContain(">12<");
		expect(html).toContain("Founders&#x27; Topper");
		expect(html).toContain("Founded 10 November 2015.");
	});

	test("still on at the last moment of 16 Nov, off from 17 Nov", () => {
		expect(banner(utc("2027-11-16T23:59:59.999"))).toContain("Titan turns");
		expect(banner(utc("2027-11-17T00:00:00"))).toBe("");
	});

	test("your own hat is worn from the banner, not in the Loadout (#1525)", () => {
		const now = utc("2027-11-12T00:00:00");
		const html = renderWithSwitches(
			<TitanBirthdayBanner now={now} owned />,
			null
		);
		expect(html).toContain("Wear it");
		expect(html).not.toContain("/loadout");
		expect(banner(now)).not.toContain("Wear it");
	});

	test("each year with a hat has its week, none after the last hat", () => {
		expect(banner(utc("2030-11-12T00:00:00"))).toContain("Jubilee Fez");
		expect(banner(utc("2031-11-12T00:00:00"))).toBe("");
	});
});

describe("?titan-birthday= staging preview", () => {
	test("a year with a hat, or auto; anything else is ignored", () => {
		expect(parseTitanBirthdayPreview("2027")).toBe(2027);
		expect(parseTitanBirthdayPreview(" 2030 ")).toBe(2030);
		expect(parseTitanBirthdayPreview("AUTO")).toBe(TITAN_BIRTHDAY_AUTO);
		expect(parseTitanBirthdayPreview("2026")).toBeNull();
		expect(parseTitanBirthdayPreview("2031")).toBeNull();
		expect(parseTitanBirthdayPreview("on")).toBeNull();
		expect(parseTitanBirthdayPreview("")).toBeNull();
		expect(parseTitanBirthdayPreview(null)).toBeNull();
	});

	test("a preview reads as noon UTC on that year's 10 Nov", () => {
		const today = utc("2026-12-22T12:00:00");
		expect(titanBirthdayPreviewNow(today, null)).toBe(today);
		const preview = titanBirthdayPreviewNow(today, 2027);
		expect(preview).toBe(utc("2027-11-10T12:00:00"));
		expect(banner(preview)).toContain("Founders&#x27; Topper");
	});
});

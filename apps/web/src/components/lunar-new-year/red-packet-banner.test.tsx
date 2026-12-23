/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import {
	RedPacketBanner,
	type RedPacketBannerState,
} from "@/components/lunar-new-year/red-packet-banner";
import {
	LUNAR_NEW_YEAR_AUTO,
	lunarNewYearPreviewNow,
	parseLunarNewYearPreview,
} from "@/lib/lunar-new-year-preview";

const utc = (iso: string) => new Date(`${iso}Z`).getTime();
const banner = (now: number, state: RedPacketBannerState = "signed-out") =>
	renderToStaticMarkup(<RedPacketBanner now={now} state={state} />);

describe("red packet banner: 6 Feb 2027 00:00 UTC to 21 Feb 00:00 UTC", () => {
	test("hidden before the festival, today included", () => {
		expect(banner(utc("2026-12-22T12:00:00"))).toBe("");
		expect(banner(utc("2027-02-05T23:59:59.999"))).toBe("");
	});

	test("on from 6 Feb 2027: the Year of the Goat, prizes and odds", () => {
		const html = banner(utc("2027-02-06T00:00:00"));
		expect(html).toContain("Lunar New Year 2027 · until 20 February");
		expect(html).toContain('Year of the <span class="lny-gold">Goat</span>');
		expect(html).toContain("with $0.88 to $18.88 of credits inside.");
		expect(html).toContain("$0.88 (30%)");
		expect(html).toContain("Sign in to take yours.");
	});

	test("still on at the last moment of 20 Feb, off from 21 Feb", () => {
		expect(banner(utc("2027-02-20T23:59:59.999"))).toContain("Goat");
		expect(banner(utc("2027-02-21T00:00:00"))).toBe("");
	});

	test("each state says what the player can do", () => {
		const day = utc("2027-02-10T12:00:00");
		expect(banner(day, "ready")).toContain("Take your red packet");
		expect(banner(day, "preview")).toContain("disabled");
		expect(banner(day, "need-play")).toContain("5 hours on Titan servers");
		expect(banner(day, "need-play")).not.toContain("Take your red packet");
		const claimed = banner(day, "claimed");
		expect(claimed).toContain("Open your red packet");
		expect(claimed).not.toContain('href="/inventory"');
		expect(claimed).not.toContain("Take your red packet");
		const taken = banner(day, "taken");
		expect(taken).toContain("You took yours.");
		expect(taken).not.toContain("<button");
	});
});

describe("?lunar-new-year= staging preview", () => {
	test("a year with a date, or auto; anything else is ignored", () => {
		expect(parseLunarNewYearPreview("2027")).toBe(2027);
		expect(parseLunarNewYearPreview(" 2028 ")).toBe(2028);
		expect(parseLunarNewYearPreview("AUTO")).toBe(LUNAR_NEW_YEAR_AUTO);
		expect(parseLunarNewYearPreview("2026")).toBeNull();
		expect(parseLunarNewYearPreview("on")).toBeNull();
		expect(parseLunarNewYearPreview("")).toBeNull();
		expect(parseLunarNewYearPreview(null)).toBeNull();
	});

	test("a preview reads as noon UTC on that year's New Year's Day", () => {
		const today = utc("2026-12-22T12:00:00");
		expect(lunarNewYearPreviewNow(today, null)).toBe(today);
		const preview = lunarNewYearPreviewNow(today, 2027);
		expect(preview).toBe(utc("2027-02-06T12:00:00"));
		expect(banner(preview, "preview")).toContain("Preview: the button");
	});
});

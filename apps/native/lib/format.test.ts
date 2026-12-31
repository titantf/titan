/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import {
	formatCountdown,
	formatCredits,
	formatDateTime,
	formatMinuteOfDay,
	hasSpoiler,
	htmlToText,
	inQuietWindow,
	parseDollars,
	plural,
	progressRatio,
	stepMinuteOfDay,
	timeAgo,
} from "./format";

test("midnight is 00:00, not 24:00", () => {
	const now = new Date(2026, 11, 30).getTime();
	expect(formatDateTime(new Date(2026, 11, 29, 0, 0), now)).toBe(
		"Tue, Dec 29, 00:00"
	);
	expect(formatDateTime(new Date(2026, 11, 29, 18, 5), now)).toBe(
		"Tue, Dec 29, 18:05"
	);
});

test("a date of another year says its year", () => {
	const date = new Date(2026, 11, 29, 18, 5);
	expect(formatDateTime(date, new Date(2027, 0, 1).getTime())).toBe(
		"Tue, Dec 29, 2026, 18:05"
	);
});

describe("money", () => {
	test("formatCredits renders cents as dollars", () => {
		expect(formatCredits(123_456)).toBe("$1,234.56");
		expect(formatCredits(5)).toBe("$0.05");
	});

	test("parseDollars accepts typed amounts", () => {
		expect(parseDollars("12.5")).toBe(1250);
		expect(parseDollars(" $1,000.05 ")).toBe(100_005);
		expect(parseDollars("12,50")).toBe(1250);
		expect(parseDollars("0.01")).toBe(1);
		expect(parseDollars("9999999.99")).toBe(999_999_999);
		expect(parseDollars("10000000")).toBeNull();
		expect(parseDollars("0")).toBeNull();
		expect(parseDollars("1.234")).toBeNull();
		expect(parseDollars("-3")).toBeNull();
		expect(parseDollars("abc")).toBeNull();
	});
});

describe("quiet hours", () => {
	test("formatMinuteOfDay", () => {
		expect(formatMinuteOfDay(0)).toBe("00:00");
		expect(formatMinuteOfDay(1350)).toBe("22:30");
		expect(formatMinuteOfDay(1440)).toBe("00:00");
		expect(formatMinuteOfDay(-30)).toBe("23:30");
	});

	test("stepMinuteOfDay wraps past midnight", () => {
		expect(stepMinuteOfDay(1410, 30)).toBe(0);
		expect(stepMinuteOfDay(0, -30)).toBe(1410);
	});

	test("inQuietWindow handles windows that wrap midnight", () => {
		expect(inQuietWindow(23 * 60, 22 * 60, 7 * 60)).toBe(true);
		expect(inQuietWindow(6 * 60, 22 * 60, 7 * 60)).toBe(true);
		expect(inQuietWindow(12 * 60, 22 * 60, 7 * 60)).toBe(false);
		expect(inQuietWindow(13 * 60, 12 * 60, 14 * 60)).toBe(true);
		expect(inQuietWindow(14 * 60, 12 * 60, 14 * 60)).toBe(false);
		expect(inQuietWindow(5, 5, 5)).toBe(false);
	});
});

describe("time", () => {
	const now = Date.UTC(2026, 9, 23, 12, 0, 0);
	test("formatCountdown", () => {
		expect(formatCountdown(now + 2 * 86_400_000 + 3 * 3_600_000, now)).toBe(
			"2d 3h"
		);
		expect(formatCountdown(now + 86_400_000, now)).toBe("1d");
		expect(formatCountdown(now + 90 * 60_000, now)).toBe("1h 30m");
		expect(formatCountdown(now + 45 * 60_000, now)).toBe("45m");
		expect(formatCountdown(now + 30_000, now)).toBe("30s");
		expect(formatCountdown(now - 1000, now)).toBe("now");
		expect(formatCountdown("garbage", now)).toBe("now");
	});

	test("timeAgo", () => {
		expect(timeAgo(now, now)).toBe("just now");
		expect(timeAgo(now - 3 * 60_000, now)).toBe("3m ago");
	});
});

describe("misc", () => {
	test("progressRatio clamps", () => {
		expect(progressRatio(5, 10)).toBe(0.5);
		expect(progressRatio(15, 10)).toBe(1);
		expect(progressRatio(1, 0)).toBe(0);
	});

	test("plural", () => {
		expect(plural(1, "ticket")).toBe("1 ticket");
		expect(plural(1200, "ticket")).toBe("1,200 tickets");
	});

	test("htmlToText", () => {
		expect(htmlToText("<p>a &amp; b</p><p>c<br>d</p>")).toBe("a & b\n\nc\nd");
	});

	test("htmlToText names a picture and a video", () => {
		expect(htmlToText('<p>Look <img src="/a.png" alt="My hat" /></p>')).toBe(
			"Look My hat"
		);
		expect(htmlToText('<img alt="" src="/a.png">')).toBe("(picture)");
		expect(htmlToText('<iframe src="https://x.test/v"></iframe>')).toBe(
			"(video)"
		);
	});
});

describe("spoilers", () => {
	const line =
		'<p>He is <span aria-label="Spoiler" class="spoiler" role="button">the <span class="red">Spy</span></span>.</p>';
	const block =
		'<p>intro</p><div class="spoiler" tabindex="0"><div class="embed">one</div><p>two</p></div><p>after</p>';

	test("a spoiler is hidden until the reader asks for it", () => {
		expect(hasSpoiler(line)).toBe(true);
		expect(htmlToText(line)).toBe("He is (spoiler).");
		expect(htmlToText(line, { spoilers: true })).toBe("He is the Spy.");
	});

	test("one over several paragraphs hides all of them", () => {
		expect(htmlToText(block)).toBe("intro\n\n(spoiler)\n\nafter");
		expect(htmlToText(block, { spoilers: true })).toBe(
			"intro\n\none\n\ntwo\n\nafter"
		);
	});

	test("one that never ends hides the rest", () => {
		expect(htmlToText('a <span class="spoiler">b <b>c</b>')).toBe(
			"a (spoiler)"
		);
	});

	test("other text has none", () => {
		expect(hasSpoiler('<span class="red">spoiler</span>')).toBe(false);
		expect(htmlToText('<span class="red">spoiler</span>')).toBe("spoiler");
	});
});

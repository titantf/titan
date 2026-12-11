/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import {
	describeChanges,
	draftErrors,
	durationLabel,
	feedHealth,
	feedUrlError,
	intervalLabel,
	needsAttention,
	sameFeedUrl,
	sortByHealth,
} from "./feed-health";
import type { FeedDraft } from "./types";

const NOW = Date.UTC(2026, 10, 30, 12, 0, 0);
const MIN = 60_000;
const DAY = 86_400_000;
const ago = (ms: number) => new Date(NOW - ms).toISOString();

const feed = (over: Partial<Parameters<typeof feedHealth>[0]> = {}) => ({
	createdAt: ago(40 * DAY),
	failures: 0,
	intervalMinutes: 15,
	lastError: null,
	lastFetchedAt: ago(4 * MIN),
	lastNewItemAt: ago(90 * MIN),
	paused: false,
	...over,
});

describe("feedHealth", () => {
	test("healthy: checked on time, says when the next check is", () => {
		const health = feedHealth(feed(), NOW);
		expect(health).toMatchObject({ label: "Healthy", state: "ok", tone: "ok" });
		expect(health.detail).toBe("Next check in 11 minutes.");
	});

	test("healthy and due", () => {
		expect(feedHealth(feed({ lastFetchedAt: ago(15 * MIN) }), NOW).detail).toBe(
			"Next check is due now."
		);
	});

	test("paused wins over everything else", () => {
		const health = feedHealth(
			feed({ failures: 9, lastFetchedAt: ago(9 * DAY), paused: true }),
			NOW
		);
		expect(health).toMatchObject({ state: "paused", tone: "off" });
	});

	test("never checked is waiting", () => {
		expect(feedHealth(feed({ lastFetchedAt: null }), NOW).state).toBe(
			"waiting"
		);
	});

	test("no check for more than three intervals is overdue", () => {
		const health = feedHealth(feed({ lastFetchedAt: ago(120 * MIN) }), NOW);
		expect(health).toMatchObject({
			label: "Overdue",
			state: "late",
			tone: "bad",
		});
		expect(health.detail).toBe(
			"No check for 2 hours. One is due every 15 minutes."
		);
		// Exactly three intervals is still on time.
		expect(feedHealth(feed({ lastFetchedAt: ago(45 * MIN) }), NOW).state).toBe(
			"ok"
		);
	});

	test("one or two failed checks: retrying, with the reason", () => {
		const health = feedHealth(
			feed({ failures: 2, lastError: "The address answered 503." }),
			NOW
		);
		expect(health).toMatchObject({ state: "retrying", tone: "warn" });
		expect(health.detail).toBe(
			"The last check failed. The address answered 503."
		);
	});

	test("three failed checks in a row: failing", () => {
		const health = feedHealth(feed({ failures: 3, lastError: null }), NOW);
		expect(health).toMatchObject({ state: "failing", tone: "bad" });
		expect(health.detail).toBe(
			"3 checks in a row failed. No reason was recorded."
		);
	});

	test("nothing new for more than 14 days is quiet", () => {
		const health = feedHealth(feed({ lastNewItemAt: ago(23 * DAY) }), NOW);
		expect(health).toMatchObject({ state: "quiet", tone: "warn" });
		expect(health.detail).toBe(
			"Nothing new for 23 days. The source may have moved or ended."
		);
	});

	test("a feed that never had an item counts from the day it was added", () => {
		expect(
			feedHealth(feed({ createdAt: ago(2 * DAY), lastNewItemAt: null }), NOW)
				.state
		).toBe("ok");
		expect(
			feedHealth(feed({ createdAt: ago(20 * DAY), lastNewItemAt: null }), NOW)
				.state
		).toBe("quiet");
	});

	test("needsAttention: bad and warn, not paused or healthy", () => {
		expect(needsAttention(feed({ failures: 1 }), NOW)).toBe(true);
		expect(needsAttention(feed({ lastFetchedAt: ago(DAY) }), NOW)).toBe(true);
		expect(needsAttention(feed({ paused: true }), NOW)).toBe(false);
		expect(needsAttention(feed(), NOW)).toBe(false);
	});
});

describe("labels", () => {
	test("durationLabel rounds down to a plain unit", () => {
		expect(durationLabel(20_000)).toBe("less than a minute");
		expect(durationLabel(MIN)).toBe("1 minute");
		expect(durationLabel(59 * MIN)).toBe("59 minutes");
		expect(durationLabel(60 * MIN)).toBe("1 hour");
		expect(durationLabel(47 * 60 * MIN)).toBe("47 hours");
		expect(durationLabel(2 * DAY)).toBe("2 days");
	});

	test("intervalLabel", () => {
		expect(intervalLabel(15)).toBe("Every 15 minutes");
		expect(intervalLabel(60)).toBe("Every hour");
		expect(intervalLabel(180)).toBe("Every 3 hours");
	});
});

describe("feedUrlError", () => {
	test("a public https address passes", () => {
		expect(feedUrlError("https://news.example.com/feed.xml")).toBeNull();
	});

	test("not an address, or not https", () => {
		expect(feedUrlError("news.example.com/feed")).toBe(
			"Enter a full address (https://…)."
		);
		expect(feedUrlError("http://news.example.com/feed")).toBe(
			"Use an https:// address."
		);
		expect(feedUrlError("file:///etc/passwd")).toBe("Use an https:// address.");
	});

	test("local names and IP addresses are refused before any fetch", () => {
		const refused =
			"Use a public web address, not an IP address or a local name.";
		for (const url of [
			"https://localhost/feed",
			"https://127.0.0.1/feed",
			"https://10.0.0.8:8443/feed",
			"https://[::1]/feed",
			"https://intranet/feed",
			"https://printer.local/feed",
			"https://db.internal/feed",
		]) {
			expect(feedUrlError(url)).toBe(refused);
		}
	});

	test("a password in the address is refused", () => {
		expect(feedUrlError("https://user:pass@news.example.com/feed")).toBe(
			"Leave the user name and password out of the address."
		);
	});

	test("the site's own feed is refused", () => {
		expect(feedUrlError("https://titan.tf/api/social/rss/activity")).toBe(
			"This is the site's own feed. Its posts are already here."
		);
	});

	test("a feed that is already added is named", () => {
		const others = [
			{ name: "Sample: TF2 news", url: "https://News.example.com/feed/" },
		];
		expect(feedUrlError("https://news.example.com/feed", others)).toBe(
			"This feed is already added as Sample: TF2 news."
		);
	});
});

describe("sameFeedUrl", () => {
	test("ignores host case and a trailing slash, keeps the query", () => {
		expect(
			sameFeedUrl("https://A.example.com/f/", "https://a.example.com/f")
		).toBe(true);
		expect(
			sameFeedUrl(
				"https://a.example.com/f?tag=1",
				"https://a.example.com/f?tag=2"
			)
		).toBe(false);
	});
});

const draft = (over: Partial<FeedDraft> = {}): FeedDraft => ({
	dailyCap: 6,
	intervalMinutes: 30,
	name: "Sample: TF2 news",
	picture: null,
	url: "https://news.example.com/feed.xml",
	...over,
});

describe("draftErrors", () => {
	test("a good draft has no errors", () => {
		expect(draftErrors(draft())).toEqual({});
	});

	test("name length and a taken name", () => {
		expect(draftErrors(draft({ name: " a " })).name).toBe(
			"Use 3 to 40 characters."
		);
		expect(
			draftErrors(draft(), [
				{ name: "sample: tf2 news", url: "https://other.example.com/feed" },
			]).name
		).toBe("Another feed has this name.");
	});

	test("the daily cap is a whole number from 1 to 24", () => {
		const message = "Enter a whole number from 1 to 24.";
		expect(draftErrors(draft({ dailyCap: 0 })).dailyCap).toBe(message);
		expect(draftErrors(draft({ dailyCap: 25 })).dailyCap).toBe(message);
		expect(draftErrors(draft({ dailyCap: 2.5 })).dailyCap).toBe(message);
		expect(draftErrors(draft({ dailyCap: Number.NaN })).dailyCap).toBe(message);
		expect(draftErrors(draft({ dailyCap: 24 })).dailyCap).toBeUndefined();
	});

	test("the interval is one of the listed times", () => {
		expect(draftErrors(draft({ intervalMinutes: 1 })).intervalMinutes).toBe(
			"Pick one of the listed times."
		);
	});
});

describe("describeChanges", () => {
	test("nothing changed", () => {
		expect(describeChanges(draft(), draft())).toBe("");
	});

	test("lists each change as a sentence for the audit log", () => {
		expect(
			describeChanges(
				draft(),
				draft({ dailyCap: 3, intervalMinutes: 60, picture: "/a.png" })
			)
		).toBe("New picture. Every 30 minutes to every hour. Daily cap 6 to 3.");
		expect(describeChanges(draft(), draft({ name: "Sample: News" }))).toBe(
			'Name "Sample: TF2 news" to "Sample: News".'
		);
	});
});

describe("sortByHealth", () => {
	test("failing and overdue first, then quiet, healthy, paused", () => {
		const feeds = [
			{ ...feed(), id: "healthy" },
			{ ...feed({ paused: true }), id: "paused" },
			{ ...feed({ lastNewItemAt: ago(30 * DAY) }), id: "quiet" },
			{ ...feed({ failures: 4 }), id: "failing" },
			{ ...feed(), id: "healthy-2" },
		];
		expect(sortByHealth(feeds, NOW).map((f) => f.id)).toEqual([
			"failing",
			"quiet",
			"healthy",
			"healthy-2",
			"paused",
		]);
	});
});

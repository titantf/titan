import { describe, expect, test } from "bun:test";

import {
	CRAWL_BURST,
	CRAWL_PAGES_PER_SECOND,
	CRAWL_PROFILES_PER_SECOND,
	crawlerName,
	createCrawlLimit,
	isOldChromeGuest,
	readsWholePage,
} from "./crawl-limit";

const CLAUDE =
	"Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ClaudeBot/1.0; +claudebot@anthropic.com)";
const CHROME =
	"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36";
const GAME =
	"Mozilla/5.0 (Windows; U; Windows NT 10.0; en-US; Valve Source Client/0; ) AppleWebKit/537.36 Chrome/126.0.6478.183 Safari/537.36";

describe("who is a crawler", () => {
	test("the ones that name themselves", () => {
		expect(crawlerName(CLAUDE)).toBe("claudebot");
		expect(crawlerName("Mozilla/5.0 (compatible; bingbot/2.0)")).toBe(
			"bingbot"
		);
		expect(crawlerName("Mozilla/5.0 (compatible; Baiduspider/2.0)")).toBe(
			"baiduspider"
		);
	});

	test("not players, the game, link previews, uptime checks or tests", () => {
		for (const agent of [
			CHROME,
			GAME,
			"Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)",
			"Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)",
			"Mozilla/5.0+(compatible; UptimeRobot/2.0; http://www.uptimerobot.com/)",
			"Mozilla/5.0 (X11; Linux x86_64) HeadlessChrome/159.0.0.0 Safari/537.36",
			"Mozilla/5.0 (Linux; Android 13; CUBOT KINGKONG 9) Chrome/159.0.0.0 Mobile Safari/537.36",
			"curl/8.5.0",
			"",
			null,
		]) {
			expect(crawlerName(agent)).toBeNull();
		}
	});
});

describe("who gets a profile as a whole (#4196)", () => {
	test("search engines, link previews, uptime checks and the game", () => {
		for (const agent of [
			"Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
			"Mozilla/5.0 (compatible; bingbot/2.0)",
			"Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)",
			"Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)",
			"Mozilla/5.0+(compatible; UptimeRobot/2.0; http://www.uptimerobot.com/)",
			GAME,
		]) {
			expect(readsWholePage(agent)).toBe(true);
		}
	});

	test("not other browsers and crawlers", () => {
		for (const agent of [CHROME, CLAUDE, "", null]) {
			expect(readsWholePage(agent)).toBe(false);
		}
	});
});

/** The crawler of 25 December 2026 (#2032). */
const OLD_CHROME =
	"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Safari/537.36";
const GUEST = { pathname: "/u/1", signedIn: false };

describe("an old desktop Chrome", () => {
	test("shares one pace while signed out", () => {
		const limit = createCrawlLimit(undefined, () => 0);
		let passed = 0;
		for (let i = 0; i < 50; i += 1) {
			passed += limit.refuses(OLD_CHROME, GUEST) ? 0 : 1;
			expect(limit.refuses(CHROME, GUEST)).toBe(false);
		}
		expect(passed).toBe(CRAWL_BURST);
		expect(limit.refuses(OLD_CHROME.replace("145", "146"), GUEST)).toBe(false);
	});

	test("is never limited signed in or on the sign-in page", () => {
		const limit = createCrawlLimit(undefined, () => 0);
		for (let i = 0; i < 50; i += 1) {
			limit.refuses(OLD_CHROME, GUEST);
			for (const visit of [
				{ ...GUEST, signedIn: true },
				{ ...GUEST, pathname: "/login" },
				{ ...GUEST, pathname: "/login/link" },
			]) {
				expect(isOldChromeGuest(OLD_CHROME, visit)).toBe(false);
				expect(limit.refuses(OLD_CHROME, visit)).toBe(false);
			}
		}
		expect(limit.refuses(OLD_CHROME, GUEST)).toBe(true);
	});
});

describe("crawl limit", () => {
	test("a burst passes, then one page per second, and it is reported once", () => {
		let at = 1_000_000;
		const lines: string[] = [];
		const limit = createCrawlLimit(
			(line) => lines.push(line),
			() => at
		);
		const passed = (pages: number) =>
			Array.from({ length: pages }, () => limit.refuses(CLAUDE)).filter(
				(refused) => !refused
			).length;
		expect(passed(50)).toBe(CRAWL_BURST);
		expect(lines).toHaveLength(1);
		at += 5000;
		expect(passed(50)).toBe(5 * CRAWL_PAGES_PER_SECOND);
		expect(lines).toHaveLength(1);
		at += 600_000;
		expect(passed(50)).toBe(CRAWL_BURST);
		expect(lines).toHaveLength(2);
	});

	test("one crawler does not use up another's pages, players always pass", () => {
		const limit = createCrawlLimit(undefined, () => 0);
		for (let i = 0; i < 50; i += 1) {
			limit.refuses(CLAUDE);
			expect(limit.refuses(CHROME)).toBe(false);
			expect(limit.refuses(GAME)).toBe(false);
		}
		expect(limit.refuses(CLAUDE)).toBe(true);
		expect(limit.refuses("Mozilla/5.0 (compatible; bingbot/2.0)")).toBe(false);
	});

	test("crawlers share one pace on profiles, search engines do not (#4196)", () => {
		let at = 0;
		const limit = createCrawlLimit(undefined, () => at);
		const agents = ["claudebot", "shapbot", "exasearchbot", "amazonbot"];
		const passed = (pathname: string) =>
			Array.from({ length: 40 }, (_, i) =>
				limit.refuses(agents[i % agents.length], { pathname, signedIn: false })
			).filter((refused) => !refused).length;
		expect(passed("/u/1")).toBe(CRAWL_BURST);
		for (const agent of ["Googlebot/2.1", "bingbot/2.0"]) {
			expect(limit.refuses(agent, GUEST)).toBe(false);
		}
		expect(limit.refuses(CHROME, GUEST)).toBe(false);
		at += 10_000;
		expect(passed("/u/1")).toBe(10 * CRAWL_PROFILES_PER_SECOND);
		at += 10_000;
		expect(passed("/maps")).toBe(agents.length * CRAWL_BURST);
	});

	test("made-up names do not grow the list without end", () => {
		const limit = createCrawlLimit(undefined, () => 0);
		const letters = "abcdefghij";
		let refused = 0;
		for (let i = 0; i < 1000; i += 1) {
			const name = [...String(i)].map((d) => letters[Number(d)]).join("");
			refused += limit.refuses(`x${name}bot/1.0`) ? 1 : 0;
		}
		expect(refused).toBe(1000 - 200 - CRAWL_BURST);
	});
});

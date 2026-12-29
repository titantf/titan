// How fast a crawler may open pages (src/proxy.ts). On 23 December 2026 one
// crawler opened 7 pages a second and was 70% of every page the site built;
// game rewards waited behind it (#1467). Crawlers that name themselves are
// limited, each on its own budget. Players, link previews (Discord, Steam,
// Slack), uptime checks and the game are never slowed down.
//
// One crawler does not name itself (#2032). On 25 December 2026 "Chrome 145",
// ten months old, opened 221,615 pages from 33,624 addresses: 45% of all
// pages, up to 2,000 in a minute, and the API answered late in those minutes.
// The versions next to it opened 175 and 600. So signed-out visits from an old
// desktop Chrome share one budget per version. Somebody who is signed in is
// never limited, and /login always opens. A crawler with a current browser:
// network-limit.ts.
//
// All of them together were still too many (#4196): on 28 December crawlers
// opened two thirds of all player profiles, nearly each one once, so a kept
// copy would not help. On profiles they now share one more budget. Search
// engines keep only their own.

import { oldChromeName } from "@hype/contracts/old-chrome";

/** Pages a crawler may open per second, over time. */
export const CRAWL_PAGES_PER_SECOND = 1;
/** Pages it may open at once after a pause. */
export const CRAWL_BURST = 10;
/** Player profiles all crawlers together may open per second (#4196). */
export const CRAWL_PROFILES_PER_SECOND = 0.5;
/** `Retry-After` of a refused page, in seconds. */
export const CRAWL_RETRY_SECONDS = 30;

/** Told apart by name up to this many; the rest share one budget. */
const MAX_CRAWLERS = 200;
const REPORT_EVERY_MS = 10 * 60_000;

/** The word a crawler names itself with: "ClaudeBot", "bingbot", "Baiduspider". */
const CRAWLER_NAME = /[a-z-]{0,40}(?:bot|crawler|spider)\b/;
/** One visit per shared link or check, not a crawl; Cubot makes phones. */
const NOT_A_CRAWL =
	/cubot|discordbot|twitterbot|slackbot|telegrambot|linkedinbot|redditbot|facebook|whatsapp|steam|uptime|statuscake|pingdom/;
/** They bring players here, so they do not share the profile budget. */
const SEARCH_ENGINE =
	/^(?:googlebot|bingbot|duckduckbot|applebot|yandexbot|baiduspider)$/;
/** A player's profile and its tabs. */
export const PROFILE = /^\/u\//;
/** The browser inside Steam and the game. */
const GAME_BROWSER = /valve|steam/;

/** The crawler's own name in lower case, null for everybody else. */
export function crawlerName(agent: string | null | undefined): string | null {
	const lower = agent?.toLowerCase() ?? "";
	if (NOT_A_CRAWL.test(lower)) {
		return null;
	}
	return CRAWLER_NAME.exec(lower)?.[0] ?? null;
}

/**
 * Has its own pace or none at all: crawlers that name themselves, link
 * previews, uptime checks, Steam and the game. The network limit
 * (network-limit.ts) leaves them out.
 */
export function isKnownVisitor(agent: string | null | undefined): boolean {
	const lower = agent?.toLowerCase() ?? "";
	return (
		NOT_A_CRAWL.test(lower) ||
		GAME_BROWSER.test(lower) ||
		CRAWLER_NAME.test(lower)
	);
}

/**
 * Always gets a profile as a whole (profile-visit.ts): search engines, link
 * previews, uptime checks, Steam and the game.
 */
export function readsWholePage(agent: string | null | undefined): boolean {
	const lower = agent?.toLowerCase() ?? "";
	return (
		NOT_A_CRAWL.test(lower) ||
		GAME_BROWSER.test(lower) ||
		SEARCH_ENGINE.test(crawlerName(agent) ?? "")
	);
}

/** What the limit has to know about a visit besides its browser. */
export interface CrawlVisit {
	pathname: string;
	signedIn: boolean;
}

/** The pages of a sign-in, the launcher's included. */
export const SIGN_IN = /^\/(?:login|connect)(?:\/|$)/;

/** Signed out on an old Chrome, and not on the way to sign in. */
export const isOldChromeGuest = (
	agent: string | null | undefined,
	{ pathname, signedIn }: CrawlVisit
): boolean =>
	!(signedIn || SIGN_IN.test(pathname)) && oldChromeName(agent) !== null;

interface Budget {
	at: number;
	refused: number;
	reportedAt: number;
	tokens: number;
}

/**
 * One limiter per web process. `refuses(agent)` is true when this page must
 * answer 429. Refused pages are reported once in ten minutes per crawler.
 */
export function createCrawlLimit(
	report: (line: string) => void = () => undefined,
	now: () => number = Date.now
) {
	const budgets = new Map<string, Budget>();
	const profiles: Budget = {
		at: now(),
		refused: 0,
		reportedAt: 0,
		tokens: CRAWL_BURST,
	};
	/** Takes one page from a budget; false when it is used up. */
	const take = (budget: Budget, name: string, at: number, pace: number) => {
		const earned = ((at - budget.at) / 1000) * pace;
		budget.tokens = Math.min(CRAWL_BURST, budget.tokens + earned);
		budget.at = at;
		if (budget.tokens >= 1) {
			budget.tokens -= 1;
			return true;
		}
		budget.refused += 1;
		if (at - budget.reportedAt >= REPORT_EVERY_MS) {
			report(`[crawl] ${name}: ${budget.refused} pages refused (429)`);
			budget.reportedAt = at;
			budget.refused = 0;
		}
		return false;
	};
	const budgetOf = (name: string, at: number): Budget => {
		const key =
			budgets.has(name) || budgets.size < MAX_CRAWLERS ? name : "others";
		let budget = budgets.get(key);
		if (!budget) {
			budget = { at, refused: 0, reportedAt: 0, tokens: CRAWL_BURST };
			budgets.set(key, budget);
		}
		return budget;
	};
	return {
		refuses(agent: string | null | undefined, visit?: CrawlVisit): boolean {
			const crawler = crawlerName(agent);
			const name =
				crawler ??
				(visit && isOldChromeGuest(agent, visit) ? oldChromeName(agent) : null);
			if (!name) {
				return false;
			}
			const at = now();
			if (!take(budgetOf(name, at), name, at, CRAWL_PAGES_PER_SECOND)) {
				return true;
			}
			const shares =
				crawler !== null &&
				!SEARCH_ENGINE.test(crawler) &&
				PROFILE.test(visit?.pathname ?? "");
			return (
				shares &&
				!take(profiles, "all on profiles", at, CRAWL_PROFILES_PER_SECOND)
			);
		},
	};
}

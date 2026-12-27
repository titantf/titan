// Pure rules for news posts in the feed: which posts show, how runs of them
// fold into one group, how an excerpt is cut, which links and pictures are
// safe to draw. No React, no clock.
import { opensNewTab } from "@hype/contracts/own-site";

import type { FeedScope, NewsPrefs } from "./types";

/** This many news posts in a row fold into one group. */
export const NEWS_GROUP_MIN = 3;
/** Longest excerpt a card shows, in characters. */
export const EXCERPT_MAX = 180;
/** Headlines listed in a folded group before "and N more". */
export const GROUP_ROWS = 4;

export type Grouped<T> =
	| { kind: "single"; entry: T }
	| { kind: "group"; entries: T[] };

/**
 * Folds every run of `min` or more news entries that follow each other into
 * one group, so bots never fill the feed. Shorter runs and everything else
 * stay single, in the same order.
 */
export function groupNewsRuns<T>(
	entries: readonly T[],
	isNews: (entry: T) => boolean,
	min = NEWS_GROUP_MIN
): Grouped<T>[] {
	const out: Grouped<T>[] = [];
	let run: T[] = [];
	const flush = () => {
		if (run.length >= min) {
			out.push({ entries: run, kind: "group" });
		} else {
			for (const entry of run) {
				out.push({ entry, kind: "single" });
			}
		}
		run = [];
	};
	for (const entry of entries) {
		if (isNews(entry)) {
			run.push(entry);
		} else {
			flush();
			out.push({ entry, kind: "single" });
		}
	}
	flush();
	return out;
}

const SPACES = /\s+/g;
const TRAILING = /[\s,;:.!?\-–—(]+$/;
const HIGH_SURROGATE = /[\uD800-\uDBFF]$/;

/**
 * Cuts plain text to `max` characters at a word boundary and ends it with an
 * ellipsis. Text that fits comes back whole (with its spaces tidied). A
 * single word longer than `max` is cut inside the word.
 */
export function trimExcerpt(text: string, max = EXCERPT_MAX): string {
	const clean = text.replace(SPACES, " ").trim();
	if (clean.length <= max) {
		return clean;
	}
	const hard = clean.slice(0, max).replace(HIGH_SURROGATE, "");
	// The cut is clean when the next character starts a new word.
	const atBoundary = clean.charAt(max) === " ";
	const lastSpace = hard.lastIndexOf(" ");
	const cut = atBoundary || lastSpace <= 0 ? hard : hard.slice(0, lastSpace);
	return `${cut.replace(TRAILING, "")}…`;
}

/**
 * A link to an outside item: a new tab that cannot reach back into the site,
 * no referrer, and no search credit for a link nobody on staff picked.
 */
const OUTSIDE_LINK = {
	rel: "noopener noreferrer nofollow",
	target: "_blank",
} as const;

/** A link of a feed: one to our own site (a news bot of ours) keeps the tab. */
export const newsLinkProps = (href: string) =>
	opensNewTab(href) ? OUTSIDE_LINK : {};

const WWW = /^www\./;

function parseHttpUrl(url: string): URL | null {
	try {
		const parsed = new URL(url);
		return parsed.protocol === "https:" || parsed.protocol === "http:"
			? parsed
			: null;
	} catch {
		return null;
	}
}

/**
 * The host a link shows as: "https://www.Example.com/a?b" is "example.com".
 * Null for anything that is not an http(s) address (never drawn as a link).
 */
export function displayHost(url: string): string | null {
	const parsed = parseHttpUrl(url);
	if (!parsed?.hostname) {
		return null;
	}
	return parsed.hostname.toLowerCase().replace(WWW, "");
}

/** The address to put in `href`, or null when it is not http(s). */
export const externalHref = (url: string): string | null =>
	parseHttpUrl(url)?.href ?? null;

/** Hosts whose pictures the site serves itself. */
export const MEDIA_HOSTS: readonly string[] = ["media.titan.tf"];

/**
 * A picture is drawn only from the site's own storage (or the site itself):
 * the reader's browser never calls the publisher. Anything else is null, and
 * the card shows no picture.
 */
export function storedPicture(
	url: string | null | undefined,
	hosts: readonly string[] = MEDIA_HOSTS
): string | null {
	if (!url) {
		return null;
	}
	if (url.startsWith("/") && !url.startsWith("//")) {
		return url;
	}
	const parsed = parseHttpUrl(url);
	return parsed?.protocol === "https:" && hosts.includes(parsed.hostname)
		? parsed.href
		: null;
}

/** The parts of a feed post these rules read. */
export interface FeedEntryLike {
	event?: unknown;
	news?: { bot: { id: string } } | null;
}

/** The scopes that show what the site posts by itself. */
const MIXED: readonly FeedScope[] = ["all", "foryou", "trending"];

/**
 * Whether a post shows for this scope and these choices. "Hide all news" and
 * a muted bot win over every scope; "users" keeps what players wrote.
 */
export function showsInFeed(
	post: FeedEntryLike,
	scope: FeedScope,
	prefs: NewsPrefs
): boolean {
	if (post.news) {
		const botId = post.news.bot.id;
		return (
			scope !== "users" &&
			!prefs.hideAll &&
			!prefs.muted.some((bot) => bot.id === botId)
		);
	}
	if (scope === "news") {
		return false;
	}
	return !post.event || MIXED.includes(scope);
}

/** How many different bots wrote these posts. */
export const sourceCount = (
	posts: readonly { news: { bot: { id: string } } }[]
): number => new Set(posts.map((post) => post.news.bot.id)).size;

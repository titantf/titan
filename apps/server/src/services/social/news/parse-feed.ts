// RSS 2.0 (and 0.9x / 1.0 RDF) and Atom 1.0 to one plain shape. Every text
// comes out as capped plain text (text.ts); links only as http(s) addresses
// resolved against the feed's own address. Items without a usable link and
// title are left out and counted, so the test panel can say so.
import {
	NEWS_ABOUT_MAX,
	NEWS_EXCERPT_MAX,
	NEWS_TITLE_MAX,
} from "@hype/contracts/news-limits";

import { FeedFetchError, fetchErrorFrom } from "./errors";
import { feedTextToPlain, httpUrl } from "./text";
import type { XmlElement } from "./xml";
import {
	child,
	childrenNamed,
	childText,
	deepText,
	parseXml,
	XmlError,
} from "./xml";

const PROLOG_ENCODING_RE =
	/<\?xml[^>]*encoding\s*=\s*["'](?<encoding>[\w-]+)["']/iu;

const CHARSET_RE = /charset\s*=\s*"?(?<charset>[\w-]+)/iu;

export interface ParsedItem {
	excerpt: string;
	/** The item's own id (`guid` / Atom `id`), or "". */
	guid: string;
	link: string;
	/** Null when the feed gives no usable date. */
	publishedAt: Date | null;
	title: string;
}

export interface ParsedFeed {
	about: string;
	/** The feed's own picture address (not fetched here), or null. */
	imageUrl: string | null;
	items: ParsedItem[];
	/** What the cleaning did, in plain sentences. */
	notes: string[];
	siteUrl: string | null;
	title: string;
}

/** Most items read from one document (feeds list newest first). */
export const MAX_ITEMS = 100;

interface Tally {
	cut: number;
	dropped: number;
	markup: number;
}

function clean(raw: string, max: number, tally: Tally): string {
	const out = feedTextToPlain(raw, max);
	tally.markup += out.hadMarkup ? 1 : 0;
	tally.cut += out.cut ? 1 : 0;
	return out.text;
}

function parseDate(raw: string): Date | null {
	const value = raw.trim();
	if (!value) {
		return null;
	}
	const at = Date.parse(value);
	return Number.isNaN(at) ? null : new Date(at);
}

/* ----------------------------------- RSS ---------------------------------- */

function rssLink(item: XmlElement, base: string): string | null {
	for (const link of childrenNamed(item, "link", "")) {
		const direct = httpUrl(deepText(link), base);
		if (direct) {
			return direct;
		}
	}
	// Some feeds put the address only in a permalink guid or an atom:link.
	const guid = child(item, "guid");
	if (guid && guid.attrs.ispermalink !== "false") {
		const fromGuid = httpUrl(deepText(guid), base);
		if (fromGuid) {
			return fromGuid;
		}
	}
	const linkEl = childrenNamed(item, "link").find((l) => l.attrs.href);
	return linkEl ? httpUrl(linkEl.attrs.href ?? "", base) : null;
}

function rssItem(
	item: XmlElement,
	base: string,
	tally: Tally
): ParsedItem | null {
	const link = rssLink(item, base);
	const body =
		childText(item, "description") ||
		childText(item, "encoded", "content") ||
		childText(item, "summary");
	const excerpt = clean(body, NEWS_EXCERPT_MAX, tally);
	const title =
		clean(childText(item, "title"), NEWS_TITLE_MAX, tally) ||
		excerpt.slice(0, 80);
	if (!(link && title)) {
		tally.dropped += 1;
		return null;
	}
	return {
		excerpt,
		guid: childText(item, "guid").slice(0, 500),
		link,
		publishedAt: parseDate(
			childText(item, "pubdate") ||
				childText(item, "date", "dc") ||
				childText(item, "published")
		),
		title,
	};
}

function rssImage(channel: XmlElement, base: string): string | null {
	const image = child(channel, "image");
	const url = image ? childText(image, "url") || image.attrs.href || "" : "";
	return url ? httpUrl(url, base) : null;
}

/* ---------------------------------- Atom ---------------------------------- */

function atomLink(el: XmlElement, base: string): string | null {
	const links = childrenNamed(el, "link");
	const alternate =
		links.find(
			// biome-ignore lint/suspicious/noUnnecessaryConditions: attrs is a string record, but an absent rel attribute reads undefined at run time
			(l) => (l.attrs.rel ?? "alternate") === "alternate" && l.attrs.href
		) ?? links.find((l) => l.attrs.href);
	return alternate ? httpUrl(alternate.attrs.href ?? "", base) : null;
}

/** Atom text constructs: `type="xhtml"` holds markup, the others text or escaped HTML. */
function atomText(el: XmlElement | undefined): string {
	if (!el) {
		return "";
	}
	if (el.attrs.type === "xhtml") {
		const open = el.raw.indexOf(">");
		const close = el.raw.lastIndexOf("</");
		return open === -1 || close <= open ? "" : el.raw.slice(open + 1, close);
	}
	return deepText(el).trim();
}

function atomEntry(
	entry: XmlElement,
	base: string,
	tally: Tally
): ParsedItem | null {
	const link = atomLink(entry, base);
	const excerpt = clean(
		atomText(child(entry, "summary")) || atomText(child(entry, "content")),
		NEWS_EXCERPT_MAX,
		tally
	);
	const title =
		clean(atomText(child(entry, "title")), NEWS_TITLE_MAX, tally) ||
		excerpt.slice(0, 80);
	if (!(link && title)) {
		tally.dropped += 1;
		return null;
	}
	return {
		excerpt,
		guid: childText(entry, "id").slice(0, 500),
		link,
		publishedAt: parseDate(
			childText(entry, "published") || childText(entry, "updated")
		),
		title,
	};
}

/* ---------------------------------- shape --------------------------------- */

function notesOf(tally: Tally, kept: number, total: number): string[] {
	const notes: string[] = [];
	const plural = (n: number, one: string, many: string) =>
		n === 1 ? one : many;
	if (tally.markup > 0) {
		notes.push(
			`Removed HTML from ${tally.markup} ${plural(tally.markup, "text", "texts")}.`
		);
	}
	if (tally.cut > 0) {
		notes.push(
			`Shortened ${tally.cut} long ${plural(tally.cut, "text", "texts")}.`
		);
	}
	if (tally.dropped > 0) {
		notes.push(
			`Left out ${tally.dropped} ${plural(tally.dropped, "item", "items")} without a title or an http(s) link.`
		);
	}
	if (total > kept + tally.dropped) {
		notes.push(`Read the newest ${MAX_ITEMS} items only.`);
	}
	return notes;
}

/**
 * Parses an RSS or Atom document fetched from `feedUrl`. Throws
 * `FeedFetchError("NOT_A_FEED")` for anything else.
 */
export function parseFeed(xml: string, feedUrl: string): ParsedFeed {
	let root: XmlElement;
	try {
		root = parseXml(xml);
	} catch (error) {
		const why = error instanceof XmlError ? error.message : "Unreadable XML";
		throw fetchErrorFrom(
			error,
			"NOT_A_FEED",
			`This is not a readable feed (${why}).`
		);
	}
	const tally: Tally = { cut: 0, dropped: 0, markup: 0 };
	if (root.name === "feed") {
		const entries = childrenNamed(root, "entry");
		const items = entries
			.slice(0, MAX_ITEMS)
			.map((e) => atomEntry(e, feedUrl, tally))
			.filter((i): i is ParsedItem => i !== null);
		const logo = childText(root, "logo") || childText(root, "icon");
		return {
			about: clean(atomText(child(root, "subtitle")), NEWS_ABOUT_MAX, tally),
			imageUrl: logo ? httpUrl(logo, feedUrl) : null,
			items,
			notes: notesOf(tally, items.length, entries.length),
			siteUrl: atomLink(root, feedUrl),
			title: clean(atomText(child(root, "title")), NEWS_TITLE_MAX, tally),
		};
	}
	const channel =
		root.name === "rss" || root.name === "rdf"
			? child(root, "channel")
			: undefined;
	if (!channel) {
		throw new FeedFetchError(
			"NOT_A_FEED",
			"This address is not an RSS or Atom feed."
		);
	}
	// RSS 2.0 keeps items inside the channel, RSS 1.0 (RDF) next to it.
	const rawItems = [
		...childrenNamed(channel, "item"),
		...childrenNamed(root, "item"),
	];
	const items = rawItems
		.slice(0, MAX_ITEMS)
		.map((i) => rssItem(i, feedUrl, tally))
		.filter((i): i is ParsedItem => i !== null);
	return {
		about: clean(childText(channel, "description"), NEWS_ABOUT_MAX, tally),
		imageUrl: rssImage(channel, feedUrl) ?? rssImage(root, feedUrl),
		items,
		notes: notesOf(tally, items.length, rawItems.length),
		siteUrl: httpUrl(childText(channel, "link", ""), feedUrl),
		title: clean(childText(channel, "title"), NEWS_TITLE_MAX, tally),
	};
}

/** The text of a fetched body: charset from the header, the XML prolog, or UTF-8. */
export function decodeBody(body: Buffer, contentType: string): string {
	const fromHeader = CHARSET_RE.exec(contentType)?.[1];
	const head = body.subarray(0, 200).toString("latin1");
	const fromProlog = PROLOG_ENCODING_RE.exec(head)?.[1];
	const label = (fromHeader ?? fromProlog ?? "utf-8").toLowerCase();
	try {
		// Any label: an unknown one throws and falls back to UTF-8 below.
		return new TextDecoder(
			label as ConstructorParameters<typeof TextDecoder>[0]
		).decode(body);
	} catch {
		return new TextDecoder("utf-8").decode(body);
	}
}

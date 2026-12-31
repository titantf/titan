import type { Metadata } from "next";

import { ENV } from "@/env";
import { sectionImage, sectionOf } from "@/lib/og/sections";

/**
 * One place for search and share metadata. Every public page builds its
 * `metadata` / `generateMetadata` result with `pageMetadata` so it gets the
 * same title style, a canonical URL on the site origin and complete Open Graph
 * and Twitter tags (Next replaces, not merges, a child's `openGraph` object, so
 * a page that set only a title would otherwise lose the site name and image).
 */

/** The brand as it appears in titles, share cards and JSON-LD (lowercase, #537). */
export const SITE_NAME = "titan.tf";
/** Appended to every page title by the root layout's template. */
export const TITLE_SUFFIX = "titan.tf";
/**
 * The tab title of a not-found.tsx, with the site's name written here. Next
 * reads that file once for each slot of the layout (the page and @modal), the
 * last time without the root layout's template, so a plain title loses it.
 */
export const missingTitle = (title: string): { absolute: string } => ({
	absolute: `${title} · ${TITLE_SUFFIX}`,
});
/** Title of the home page (absolute: no suffix). */
export const HOME_TITLE =
	"titan.tf · Team Fortress 2 servers, trading and community";

const TRAILING_SLASH = /\/$/;

/** The site origin without a trailing slash (https://titan.tf in production). */
export const SITE_URL = ENV.NEXT_PUBLIC_APP_URL.replace(TRAILING_SLASH, "");

/** The default 1200x630 share card (apps/web/public/og/titan.png). */
export const DEFAULT_OG_IMAGE = {
	alt: "titan.tf: Team Fortress 2 servers, trading and community",
	height: 630,
	url: "/og/titan.png",
	width: 1200,
} as const;

/** An absolute URL on the site origin for a path ("/servers" -> https://titan.tf/servers). */
export function absoluteUrl(path: string): string {
	if (ABSOLUTE.test(path)) {
		return path;
	}
	return `${SITE_URL}${path.startsWith("/") ? path : `/${path}`}`;
}

const WHITESPACE = /\s+/g;
/** Markdown that a reader would see as stray signs; a name keeps its own. */
const LINE_MARKS = /^[ \t]*(?:#{1,6}|>|\*)[ \t]+/gm;
const LINK = /\[([^[\]]+)\]\((?:https?:\/)?\/[^()\s]*\)/g;
const EMPHASIS = /\*\*|`+/g;
/** The first half of an emoji whose second half was cut off. */
const HALF_SIGN = /[\uD800-\uDBFF]$/;
const TRAILING_PUNCTUATION = /[\s,;:.-]+$/;
const ABSOLUTE = /^https?:\/\//;

/**
 * A meta description from free text (a forum post, a bio): Markdown and line
 * breaks out, cut on a word boundary to at most `max` characters. Names keep
 * their brackets, underscores and "#" ("[TITAN] some_player #1").
 */
export function describe(text: string, max = 160): string {
	const flat = text
		.replace(LINE_MARKS, "")
		.replace(LINK, "$1")
		.replace(EMPHASIS, "")
		.replace(WHITESPACE, " ")
		.trim();
	if (flat.length <= max) {
		return flat;
	}
	const cut = flat.slice(0, max - 1).replace(HALF_SIGN, "");
	const space = cut.lastIndexOf(" ");
	return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(TRAILING_PUNCTUATION, "")}…`;
}

export interface PageSeo {
	/** Article dates (ISO), with `type: "article"`. */
	article?: { modifiedTime?: string; publishedTime?: string };
	/** 140 to 160 characters for section pages; built from real data on detail pages. */
	description: string;
	/**
	 * Share image. Omit for the default card; pass `null` on a segment that has
	 * its own `opengraph-image` file so the file's image is the only one.
	 */
	image?: { url: string; width?: number; height?: number; alt?: string } | null;
	/** Keep the page out of search results (it still passes link signals). */
	noindex?: boolean;
	/** Path on the site ("/servers"); becomes the canonical and og:url. */
	path: string;
	/** Page title without the site suffix; `absolute` skips the suffix. */
	title: string | { absolute: string };
	/** Open Graph type: "website" (default), "profile" or "article". */
	type?: "website" | "profile" | "article";
}

/**
 * The share image of a page that passes none: its section's card
 * (lib/og/sections.ts, #435), else the default card.
 */
export function defaultImage(path: string): NonNullable<PageSeo["image"]> {
	const section = sectionOf(path);
	return section ? sectionImage(section) : DEFAULT_OG_IMAGE;
}

/** The complete metadata of a page: title, description, canonical, OG, Twitter, robots. */
export function pageMetadata(seo: PageSeo): Metadata {
	const url = absoluteUrl(seo.path);
	const shareTitle =
		typeof seo.title === "string"
			? `${seo.title} · ${TITLE_SUFFIX}`
			: seo.title.absolute;
	const images =
		seo.image === null ? undefined : [seo.image ?? defaultImage(seo.path)];
	const openGraph = {
		description: seo.description,
		...(images ? { images } : {}),
		locale: "en_US",
		siteName: SITE_NAME,
		title: shareTitle,
		url,
	};
	return {
		alternates: { canonical: url },
		description: seo.description,
		openGraph:
			seo.type === "article"
				? { ...openGraph, ...seo.article, type: "article" }
				: { ...openGraph, type: seo.type ?? "website" },
		...(seo.noindex ? { robots: { follow: true, index: false } } : {}),
		title: seo.title,
		twitter: {
			card: "summary_large_image",
			description: seo.description,
			...(images ? { images } : {}),
			site: "@titan_tf",
			title: shareTitle,
		},
	};
}

/** Metadata for a page that must stay out of search (settings, carts, staff tools). */
export const NOINDEX: Metadata = { robots: { follow: false, index: false } };

/**
 * A page that stays out of search and still says what it is when its link is
 * shared: a cart, a form, a player's own list (#5351).
 */
export const privateMetadata = (seo: Omit<PageSeo, "noindex">): Metadata => ({
	...pageMetadata(seo),
	...NOINDEX,
});

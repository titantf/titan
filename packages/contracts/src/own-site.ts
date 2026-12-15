import { isOwnHost } from "./news-limits";

/**
 * Our own links (this site, its docs, every other titan.tf subdomain) stay in
 * the same tab with no new-tab treatment, so Back always works between them.
 * Only third-party links (GitHub, Discord, Steam, ...) open a new tab. Shared
 * by the web app and the docs app (apps/fumadocs).
 */

const WEB_SCHEME = /^https?:$/;
/** Host names of local development and test builds, which count as ours. */
const DEV_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
/** The main site's own host names: a link there is a path of this app. */
const SITE_HOSTS = new Set(["titan.tf", "www.titan.tf"]);

const isAppRelative = (href: string): boolean =>
	href.startsWith("/") && !href.startsWith("//");

function parse(href: string): URL | null {
	try {
		return new URL(href);
	} catch {
		return null;
	}
}

/** True for titan.tf, any subdomain of it, and local dev hosts. */
export function isOwnSiteHost(host: string): boolean {
	return isOwnHost(host) || DEV_HOSTS.has(host.toLowerCase());
}

/**
 * True when the link stays with us: a path, a fragment, a query, or a web
 * address on one of our hosts. Third-party addresses, `mailto:` and other
 * schemes are not ours.
 */
export function isOwnHref(href: string): boolean {
	if (isAppRelative(href) || href.startsWith("#") || href.startsWith("?")) {
		return true;
	}
	const url = parse(href);
	return (
		url !== null && WEB_SCHEME.test(url.protocol) && isOwnSiteHost(url.hostname)
	);
}

/**
 * The in-app path for a link to the main site (`https://titan.tf/maps?x#y` is
 * `/maps?x#y`), so it can use client navigation. Null for anything else,
 * including our other subdomains (docs.titan.tf), which are full page loads.
 */
export function ownSitePath(href: string): string | null {
	if (isAppRelative(href)) {
		return href;
	}
	const url = parse(href);
	if (!(url && WEB_SCHEME.test(url.protocol) && SITE_HOSTS.has(url.hostname))) {
		return null;
	}
	return `${url.pathname}${url.search}${url.hash}`;
}

/** True only for a third-party web address: the one kind that gets a new tab. */
export function opensNewTab(href: string): boolean {
	const url = parse(href);
	return (
		url !== null &&
		WEB_SCHEME.test(url.protocol) &&
		!isOwnSiteHost(url.hostname)
	);
}

/**
 * Anchor props for any link whose address is not known up front: nothing for
 * our own links, a new tab without opener or referrer for third-party ones.
 */
export function linkTargetProps(href: string): {
	rel?: string;
	target?: "_blank";
} {
	return opensNewTab(href)
		? { rel: "noopener noreferrer", target: "_blank" }
		: {};
}

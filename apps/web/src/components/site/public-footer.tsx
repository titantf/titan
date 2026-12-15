"use client";

import { usePathname } from "next/navigation";

import { BuildFooter } from "./build-stamp";
import { SiteFooter } from "./site-footer";

/**
 * The reading pages a visitor reaches without signing in: news (blog,
 * patches, Return of the Legends), help and support, the docs and the legal
 * pages.
 * Editors (`/blog/new`, `/help/article/1/edit`) and app pages keep the shell
 * clean. The landing (`/` when signed out) renders the footer itself, since
 * `/` is the timeline once signed in.
 */
const PUBLIC_PAGE_RES: readonly RegExp[] = [
	/^\/(?:help|support|support\/report|apply|sponsorship|startups|downloads|rules|terms|privacy|formatting|return-of-the-legends|blog|patches)$/,
	/^\/help\/(?:topics|article)\/[^/]+$/,
	/^\/(?:blog|patches)\/(?!new$)[^/]+$/,
	/^\/docs(?:\/.+)?$/,
];

const TRAILING_SLASH_RE = /\/+$/;

/** Whether the page at `pathname` ends with the site footer. */
export function hasPublicFooter(pathname: string | null): boolean {
	if (!pathname) {
		return false;
	}
	const path = pathname.replace(TRAILING_SLASH_RE, "") || "/";
	return PUBLIC_PAGE_RES.some((re) => re.test(path));
}

/**
 * The site footer under the public reading pages (`hasPublicFooter`); every
 * other page ends with the build line alone (BuildFooter).
 */
export function PublicFooter() {
	const pathname = usePathname();
	return hasPublicFooter(pathname) ? <SiteFooter /> : <BuildFooter />;
}

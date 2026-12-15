import { createGetUrl } from "fumadocs-core/source";

export const appName = "Titan Docs";
export const docsRoute = "/docs";
export const docsImageRoute = "/og/docs";
export const docsContentRoute = "/llms.mdx/docs";

/** Origin of the main titan.tf web app (nav links, "open on site" links). */
export const siteUrl = (
	process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3001"
).replace(/\/+$/, "");

/** Public origin of this docs site (sitemap, robots, metadataBase). */
export const docsUrl = (
	process.env.NEXT_PUBLIC_DOCS_URL ?? "http://localhost:4000"
).replace(/\/+$/, "");

const HTTP_URL = /^https?:\/\//i;

/** titan.tf and its subdomains: our own sites, never a new tab. */
export function isOwnHref(href: string | undefined): boolean {
	if (!(href && HTTP_URL.test(href))) {
		return false;
	}
	try {
		const host = new URL(href).hostname.toLowerCase();
		const site = new URL(siteUrl).hostname.toLowerCase();
		return host === site || host === "titan.tf" || host.endsWith(".titan.tf");
	} catch {
		return false;
	}
}

/** Build an absolute URL on the main site, e.g. `siteHref("/commands")`. */
export function siteHref(path = "/"): string {
	return `${siteUrl}${path.startsWith("/") ? path : `/${path}`}`;
}

const getContentUrl = createGetUrl(docsContentRoute);

export function getPageMarkdownUrl(page: { slugs: string[]; locale?: string }) {
	const segments = [...page.slugs, "content.md"];

	return { segments, url: getContentUrl(segments, page.locale) };
}

const getImageUrl = createGetUrl(docsImageRoute);

export function getPageImageUrl(page: { slugs: string[]; locale?: string }) {
	const segments = [...page.slugs, "image.png"];

	return { segments, url: getImageUrl(segments, page.locale) };
}

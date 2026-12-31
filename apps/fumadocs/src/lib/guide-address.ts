import { docsUrl, siteUrl } from "./shared";

/** `/`, `/docs` and every page under it, except the API reference (`/docs/api`). */
const GUIDE = /^\/(?:docs(?!\/api(?:[/?#]|$))(?:[/?#].*)?)?$/;

/** A page below `/docs/api`. */
const REFERENCE_PAGE = /^\/docs\/api\/[^?#]/;

/** Whether a link goes to a page of the API reference, not to its front page. */
export const isReferencePage = (href: string): boolean =>
	REFERENCE_PAGE.test(href);

/**
 * Where a link to a page of the docs goes. The guides are pages of titan.tf,
 * and docs.titan.tf answers their paths with a redirect to it. The browser may
 * not follow that redirect when it loads a page ahead of time, so on the live
 * docs a guide's link is its full address on the site. The API reference stays
 * a path here. In development this app shows the guides itself.
 */
export function guideAddress(
	href: string,
	origins = { docs: docsUrl, site: siteUrl }
): string {
	if (!(origins.docs.startsWith("https:") && GUIDE.test(href))) {
		return href;
	}
	return `${origins.site}${href === "/" ? "/docs" : href}`;
}

import { docsUrl, siteUrl } from "./shared";

/** `/`, `/docs` and every page under it, except the API reference (`/docs/api`). */
const GUIDE = /^\/(?:docs(?!\/api(?:[/?#]|$))(?:[/?#].*)?)?$/;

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

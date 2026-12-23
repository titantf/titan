import { ORGANIZATION_ID, WEBSITE_ID } from "@/components/seo/json-ld";
import { EXTERNAL_LINKS } from "@/lib/external-links";
import { EXTERNAL_REDIRECTS } from "@/lib/legacy-redirects";
import { absoluteUrl, SITE_NAME, SITE_URL } from "@/lib/seo";

/** The home page's description, also the default of every page. */
export const HOME_DESCRIPTION =
	"Team Fortress 2 community servers in Asia, Europe, the Americas and Oceania since 2015. Earn XP, gems and items as you play, then trade them with other players.";

/** The square Titan icon (1024x1024 PNG) from the brand kit. */
export const LOGO_PATH = "/brand/kit/icon/titan-icon-blue.png";

/** Where a legacy short link (`/twitter`) sends people: the real profile. */
function shortLinkTarget(source: string): string {
	const target = EXTERNAL_REDIRECTS.find(([from]) => from === source)?.[1];
	if (!target) {
		throw new Error(`No short link ${source}`);
	}
	return target;
}

/** Titan's own profiles elsewhere, the same ones the short links open. */
export const SAME_AS = [
	EXTERNAL_LINKS.discord,
	EXTERNAL_LINKS.steamGroup,
	shortLinkTarget("/twitter"),
	shortLinkTarget("/youtube"),
	shortLinkTarget("/instagram"),
];

/**
 * The Organization and WebSite nodes for the home page. The WebSite's
 * SearchAction is the site search at /search?q=.
 */
export function siteJsonLd(): Record<string, unknown>[] {
	return [
		{
			"@id": ORGANIZATION_ID,
			"@type": "Organization",
			logo: {
				"@type": "ImageObject",
				height: 1024,
				url: absoluteUrl(LOGO_PATH),
				width: 1024,
			},
			name: SITE_NAME,
			sameAs: SAME_AS,
			url: SITE_URL,
		},
		{
			"@id": WEBSITE_ID,
			"@type": "WebSite",
			name: SITE_NAME,
			potentialAction: {
				"@type": "SearchAction",
				"query-input": "required name=search_term_string",
				target: {
					"@type": "EntryPoint",
					urlTemplate: `${SITE_URL}/search?q={search_term_string}`,
				},
			},
			publisher: { "@id": ORGANIZATION_ID },
			url: SITE_URL,
		},
	];
}

/** Search results cut a longer page title. */
const TITLE_MAX = 65;
/** What pageMetadata (lib/seo.ts) puts behind every title. */
const SUFFIX_LENGTH = " · titan.tf".length;

/**
 * The first of the titles that search results show whole, the site's name
 * included; the last one when each of them is too long.
 */
export function fitTitle(...titles: [string, ...string[]]): string {
	return (
		titles.find((title) => title.length + SUFFIX_LENGTH <= TITLE_MAX) ??
		titles.at(-1) ??
		titles[0]
	);
}

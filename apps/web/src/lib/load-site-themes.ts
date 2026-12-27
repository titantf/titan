/**
 * Loads the styles of the site themes (#2933), for a page that came without
 * them. Resolves once they are on the page, so a theme that is put on after it
 * never shows half dressed.
 */
export const loadSiteThemes = () =>
	import("@/components/site-themes/site-theme-sheet");

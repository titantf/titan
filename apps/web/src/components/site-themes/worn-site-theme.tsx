"use client";

import dynamic from "next/dynamic";

/**
 * The styles of the worn site theme (site-theme-sheet.tsx), in the head of the
 * page the server sends. No `loading`: that would be a boundary of its own, and
 * the page could be shown before the styles are there.
 */
export const WornSiteTheme = dynamic(() =>
	import("./site-theme-sheet").then((m) => m.SiteThemeSheet)
);

import { searchReady } from "@/components/core/site-search";

/** What to try next when the site search found nothing (#2324). */
export const searchHint = (typed: string): string =>
	searchReady(typed.trim())
		? "Check the spelling or use fewer words. Players are found by the start of their name."
		: "Type at least 2 letters to search players, items, maps and the docs.";

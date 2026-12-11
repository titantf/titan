"use client";

import { createContext, useContext } from "react";

/** Where the news parts link to. The preview page swaps these for its own. */
export interface NewsLinks {
	/** The admin page that manages the feeds. */
	admin: string;
	/** A bot's profile. */
	bot: (slug: string) => string;
	/** The player's news settings. */
	settings: string;
}

/** Proposed live addresses (neither page exists yet). */
export const LIVE_NEWS_LINKS: NewsLinks = {
	admin: "/admin/feeds",
	bot: (slug) => `/bots/${slug}`,
	settings: "/settings/general#news",
};

const NewsLinksContext = createContext<NewsLinks>(LIVE_NEWS_LINKS);

export const NewsLinksProvider = NewsLinksContext.Provider;

export const useNewsLinks = (): NewsLinks => useContext(NewsLinksContext);

// What is new since a player last looked, per part of the site (#1559): one
// request answers every section, one "last seen" time per section is kept on
// the account. titan.tf and the launcher draw the same counters from it.

/** The parts of the site that count what is new. */
export const NEWS_SECTIONS = [
	"daily",
	"campaign",
	"contract-market",
	"shop",
	"supply",
] as const;
export type NewsSection = (typeof NEWS_SECTIONS)[number];

export const NEWS_PATH = "/api/me/news";

/** The page of each section: the sidebar entry that carries its counter. */
export const NEWS_HREF: Record<NewsSection, string> = {
	campaign: "/contracts/campaign",
	"contract-market": "/contracts/bounties",
	daily: "/contracts/daily",
	shop: "/shop",
	supply: "/supply",
};

/** What a section is called where a player turns its counter on or off. */
export const NEWS_LABEL: Record<
	NewsSection,
	{ description: string; title: string }
> = {
	campaign: {
		description: "New campaigns and contract packs.",
		title: "Campaigns",
	},
	"contract-market": {
		description: "New contracts on the Contract market.",
		title: "Contract market",
	},
	daily: {
		description: "New daily and side contracts.",
		title: "Daily contracts",
	},
	shop: {
		description: "Items added to the shop.",
		title: "Shop",
	},
	supply: {
		description: "Offers that opened or were restocked.",
		title: "Supply Store",
	},
};

export const NEWS_LIMITS = {
	/** Only this many days back count as new, however long a player was away. */
	days: 30,
	/** Ids sent per section; `count` is always the full number. */
	ids: 100,
	readsPerMinute: 120,
	writesPerMinute: 120,
} as const;

export interface SectionNews {
	/** When the list was worked out: what "seen" is sent back with. */
	at: string;
	/** Something waits to be claimed: the counter is a "!" until it is done. */
	claim: boolean;
	/** How many are new. */
	count: number;
	id: NewsSection;
	/** The new ones, newest first. */
	ids: string[];
}

export interface News {
	/** The sections this player turned off. */
	off: NewsSection[];
	/** Only the sections with something new or something to claim. */
	sections: SectionNews[];
}

/** Body of `PUT /api/me/news/seen`. */
export interface NewsSeen {
	at: string;
	section: NewsSection;
}

/** Body of `PUT /api/me/news/shown`. */
export interface NewsShown {
	section: NewsSection;
	shown: boolean;
}

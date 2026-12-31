/**
 * The pages of votes, the workshop, its collections and your favourites that
 * are tabs of one another (#1637): the one list behind their tabs, titles,
 * descriptions and the redirects of their old `?scope=` and `?tab=` links
 * (lib/addresses/community.ts). The community votes are a tab of the Forum
 * (#1923); votes on items stay in the workshop.
 */
export const VOTES_PAGES = {
	all: {
		description:
			"The Titan voting board: open, closed and featured community questions with the share of votes for each answer. Vote, back an answer with tickets, earn payouts.",
		path: "/forum/votes",
		tab: "Board",
		title: "Voting Board",
	},
	mine: {
		description: "Votes you created.",
		path: "/forum/votes/mine",
		tab: "Your votes",
		title: "My votes",
	},
} as const;

export const WORKSHOP_PAGES = {
	all: {
		description:
			"The Titan workshop: items, weapons, maps and missions made by players for the TF2 servers. Rate submissions and follow which ones are accepted into the game.",
		path: "/workshop",
		title: "Workshop",
	},
	mine: {
		description:
			"What you sent to the workshop: how players rate it and which of it is accepted.",
		path: "/workshop/mine",
		title: "My submissions",
	},
} as const;

export const COLLECTIONS_PAGES = {
	all: {
		description:
			"Ordered lists of Titan workshop maps, items and missions that players put together, with featured picks first, sorted by top, newest or most favourited.",
		path: "/workshop/collections",
		tab: "Everyone",
		title: "Workshop collections",
	},
	mine: {
		description: "Your own lists of workshop submissions.",
		path: "/workshop/collections/mine",
		tab: "Mine",
		title: "My collections",
	},
} as const;

export const FAVOURITES_PAGES = {
	collections: {
		description:
			"The collections you starred in the workshop, newest first. Only you see this list.",
		path: "/workshop/favourites/collections",
		tab: "Collections",
		title: "My favourite collections",
	},
	submissions: {
		description:
			"The submissions you starred in the workshop, newest first. Only you see this list.",
		path: "/workshop/favourites",
		tab: "Submissions",
		title: "My favourites",
	},
} as const;

export type FavouritesTab = keyof typeof FAVOURITES_PAGES;

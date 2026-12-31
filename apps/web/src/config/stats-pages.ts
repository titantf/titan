/**
 * The pages of Statistics (titantf/titan#5424), in the order of its tabs: the
 * one list behind the pages (app/(site)/stats) and the tabs
 * (components/stats/statistics-dashboard.tsx).
 */
export const STATS_PAGES = {
	overview: {
		description:
			"Titan in numbers: unique players and countries, hours played, kills, XP, gems and items, new and returning TF2 players, forum and post activity, updated daily.",
		label: "Overview",
		path: "/stats",
		title: "Statistics",
	},
	games: {
		description:
			"Game sessions and playtime on Titan's TF2 servers by hour, by day and by day of the week.",
		label: "Games",
		path: "/stats/games",
		title: "Games · Statistics",
	},
	servers: {
		description:
			"Sessions and playtime of every Titan TF2 server, for the last day, week, month and year.",
		label: "Servers",
		path: "/stats/servers",
		title: "Servers · Statistics",
	},
	players: {
		description:
			"How many people play on Titan's TF2 servers: the last 24 hours, the peak of every day and the busiest hours.",
		label: "Players",
		path: "/stats/players",
		title: "Players · Statistics",
	},
	chat: {
		description:
			"Chat messages on Titan's TF2 servers by hour, by day and by day of the week.",
		label: "Chat",
		path: "/stats/chat",
		title: "Chat · Statistics",
	},
	research: {
		description: "Mass disconnects from the game servers, for staff.",
		label: "Research",
		path: "/stats/research",
		title: "Research · Statistics",
	},
} as const;

export type StatsTab = keyof typeof STATS_PAGES;

/** What `pageMetadata` takes for one of the pages. */
export const statsSeo = (tab: StatsTab) => ({
	description: STATS_PAGES[tab].description,
	// Only staff see what is on it.
	noindex: tab === "research",
	path: STATS_PAGES[tab].path,
	title: STATS_PAGES[tab].title,
});

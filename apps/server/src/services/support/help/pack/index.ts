// Help center content pack, read by ../sync. Topics in display order;
// articles in the topic files (see ./types for how to edit one).

import { accountArticles } from "./account";
import { administrationArticles } from "./administration";
import { arcade1Articles } from "./arcade-1";
import { arcade2Articles } from "./arcade-2";
import { bansArticles } from "./bans";
import { community1Articles } from "./community-1";
import { community2Articles } from "./community-2";
import { developmentArticles } from "./development";
import { eventsArticles } from "./events";
import { gemsArticles } from "./gems";
import { gettingStartedArticles } from "./getting-started";
import { market1Articles } from "./market-1";
import { market2Articles } from "./market-2";
import { othersArticles } from "./others";
import { plusArticles } from "./plus";
import { progression1Articles } from "./progression-1";
import { progression2Articles } from "./progression-2";
import { reportsArticles } from "./reports";
import { servers1Articles } from "./servers-1";
import { servers2Articles } from "./servers-2";
import { storeArticles } from "./store";
import { troubleshootArticles } from "./troubleshoot";
import type { HelpPackArticle, HelpPackCategory } from "./types";
import { websiteArticles } from "./website";

export type { HelpPackArticle, HelpPackCategory } from "./types";

export const HELP_PACK_CATEGORIES: readonly HelpPackCategory[] = [
	{
		description: "New to Titan? Start here.",
		key: "getting-started",
		legacyNames: ["Getting Started"],
		name: "Getting Started",
		priority: 1,
	},
	{
		description: "Signing in, your profile, settings and privacy.",
		key: "account",
		legacyNames: [],
		name: "Account & Settings",
		priority: 2,
	},
	{
		description: "Joining our servers, game modes, maps and commands.",
		key: "servers",
		legacyNames: ["Maps"],
		name: "Servers & Maps",
		priority: 3,
	},
	{
		description:
			"Fixes for crashes, missing files, sound and connection problems.",
		key: "troubleshoot",
		legacyNames: ["Troubleshoot"],
		name: "Troubleshoot",
		priority: 4,
	},
	{
		description: "Levels, XP, ranks and rewards for playing.",
		key: "progression",
		legacyNames: ["Progression"],
		name: "Progression",
		priority: 5,
	},
	{
		description: "Earning and spending gems, our site currency.",
		key: "gems",
		legacyNames: ["Gems"],
		name: "Gems & Credits",
		priority: 6,
	},
	{
		description: "Buying items, orders, payments and refunds.",
		key: "store",
		legacyNames: ["Store"],
		name: "Store",
		priority: 7,
	},
	{
		description: "Our membership: perks, billing and customization.",
		key: "plus",
		legacyNames: ["Titan Plus"],
		name: "Titan Plus",
		priority: 8,
	},
	{
		description: "Buying, selling and trading items with other players.",
		key: "market",
		legacyNames: [],
		name: "Market & Trading",
		priority: 9,
	},
	{
		description: "Gem games on the site and how fairness is checked.",
		key: "arcade",
		legacyNames: [],
		name: "Arcade",
		priority: 10,
	},
	{
		description: "Events, giveaways and seasonal fun.",
		key: "events",
		legacyNames: ["Events"],
		name: "Events",
		priority: 11,
	},
	{
		description: "Forums, chat, the Workshop, profiles and friends.",
		key: "community",
		legacyNames: [],
		name: "Community",
		priority: 12,
	},
	{
		description: "Using titan.tf: pages, posts and notifications.",
		key: "website",
		legacyNames: ["Website"],
		name: "Website",
		priority: 13,
	},
	{
		description: "Reporting players, bugs and content to staff.",
		key: "reports",
		legacyNames: ["Reports"],
		name: "Reports",
		priority: 14,
	},
	{
		description: "Bans, mutes and how to appeal.",
		key: "bans",
		legacyNames: ["Bans"],
		name: "Bans",
		priority: 15,
	},
	{
		description: "The team behind Titan and how to join it.",
		key: "administration",
		legacyNames: ["Administration"],
		name: "Administration",
		priority: 16,
	},
	{
		description: "How Titan is built and how to contribute.",
		key: "development",
		legacyNames: ["Development"],
		name: "Development",
		priority: 17,
	},
	{
		description: "Everything that does not fit another topic.",
		key: "others",
		legacyNames: ["Others"],
		name: "Others",
		priority: 18,
	},
];

export const HELP_PACK_ARTICLES: readonly HelpPackArticle[] = [
	...gettingStartedArticles,
	...accountArticles,
	...servers1Articles,
	...servers2Articles,
	...troubleshootArticles,
	...progression1Articles,
	...progression2Articles,
	...gemsArticles,
	...storeArticles,
	...plusArticles,
	...market1Articles,
	...market2Articles,
	...arcade1Articles,
	...arcade2Articles,
	...eventsArticles,
	...community1Articles,
	...community2Articles,
	...websiteArticles,
	...reportsArticles,
	...bansArticles,
	...administrationArticles,
	...developmentArticles,
	...othersArticles,
];

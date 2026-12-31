/**
 * What the site search lists (#819), in the search menu and on /search alike:
 * the pages, settings and achievements this browser knows, what the server
 * found and what the docs search found, the group with the best match first.
 */
import {
	bestGroupsFirst,
	foldName,
	MATCH,
	matchScore,
	rankByName,
} from "@hype/contracts/search-rank";
import { AwardIcon, type LucideIcon, UserIcon } from "lucide-react";

import { ACHIEVEMENTS } from "@/components/achievements/catalog";
import type { SearchSection } from "@/components/core/types";
import type { NavFlags } from "@/config/nav-rules";
import { type ProfilePlace, profileHref } from "@/config/profile-pages";

import type { DocsResult } from "./docs/found";
import { PAGE_RESULTS_MAX, pageResults } from "./page-search";
import { askedFor } from "./search-question";
import {
	entryGroup,
	entryHref,
	menuSettings,
	settingsEntries,
} from "./settings-index";
import type { RevealTarget } from "./settings-reveal";

export type FoundItem = SearchSection["items"][number] & {
	/** Not a route of this app: opened as a link (lib/open-nav-href.ts). */
	external?: boolean;
	icon?: LucideIcon;
	/** A setting: its row is lit up once its page is open. */
	reveal?: RevealTarget;
};

export interface FoundGroup {
	items: FoundItem[];
	key: string;
	title: string;
}

export interface SearchViewer {
	role?: string | null;
	/** A staff account: its settings have the Security tab. */
	staff?: boolean;
	/** Null without a profile: then no page of their own is listed. */
	steamId: string | null;
}

/** The viewer's own pages, which the menu's catalog cannot name. */
const OWN_PAGES: readonly {
	icon: LucideIcon;
	keywords: readonly string[];
	place: ProfilePlace;
	title: string;
}[] = [
	{
		icon: UserIcon,
		keywords: ["my profile", "guestbook", "my posts"],
		place: "activity",
		title: "Your profile",
	},
	{
		icon: AwardIcon,
		keywords: ["achievements", "coins", "years of service"],
		place: "achievements",
		title: "Your achievements",
	},
	{
		icon: UserIcon,
		keywords: ["my stats", "my kills", "time played"],
		place: "statistics",
		title: "Your statistics",
	},
];
const ownNames = new Map(
	OWN_PAGES.map((page) => [page, foldName(page.title, page.keywords)])
);

/** Typed as in the game's chat: the command comes before the page (#2322). */
const CHAT_COMMAND = /^[!/]\w/;
const CHAT_COMMAND_COST = 10;
/** A page of the same name wins from the setting. */
const SETTING_COST = 5;
/** Every setting of a card whose name was typed ("theme"), over any item. */
const SETTING_GROUP = 88;
/** Achievements have everyday names ("Wallflower"): most things win. */
const ACHIEVEMENT_COST = 10;
const ACHIEVEMENTS_MAX = 4;
/** The task with its number out: "Get {n} kills" is found by "get kills". */
const NUMBER = /\s*\{n\}/;
const achievementNames = new Map(
	ACHIEVEMENTS.map((achievement) => [
		achievement,
		foldName(achievement.name, [achievement.task.replace(NUMBER, "")]),
	])
);

function pageItems(
	query: string,
	viewer: SearchViewer | null,
	flags: NavFlags | undefined
): FoundItem[] {
	const steamId = viewer?.steamId;
	const own = steamId
		? rankByName(
				OWN_PAGES,
				query,
				(page) => ownNames.get(page) ?? foldName(page.title)
			).map(({ row, score }) => ({
				external: false,
				href: profileHref(steamId, row.place),
				icon: row.icon,
				id: row.place,
				score,
				title: row.title,
			}))
		: [];
	const cost = CHAT_COMMAND.test(query) ? CHAT_COMMAND_COST : 0;
	return [...own, ...pageResults(query, viewer, flags)]
		.map((page) => ({ ...page, score: Math.max(1, page.score - cost) }))
		.sort((a, b) => b.score - a.score)
		.slice(0, PAGE_RESULTS_MAX);
}

const settingItems = (query: string, staff?: boolean): FoundItem[] =>
	menuSettings(query, undefined, settingsEntries(staff))
		.map(({ entry }) => ({
			description: entryGroup(entry),
			href: entryHref(entry),
			id: `${entryHref(entry)} ${entry.label}`,
			reveal: { anchor: entry.anchor, card: entry.card },
			// Found by its explanation or its other words only: a text match.
			score: Math.max(
				MATCH.text,
				matchScore(query, entry.label) - SETTING_COST,
				matchScore(query, entry.group) >= MATCH.keyword ? SETTING_GROUP : 0
			),
			title: entry.label,
		}))
		.sort((a, b) => b.score - a.score);

const achievementItems = (query: string, steamId: string): FoundItem[] =>
	rankByName(
		ACHIEVEMENTS,
		query,
		(row) => achievementNames.get(row) ?? foldName(row.name),
		ACHIEVEMENTS_MAX
	).map(({ row, score }) => ({
		description:
			row.goals[0] === 1 && row.once
				? row.once
				: row.task.replace("{n}", String(row.goals[0])),
		href: profileHref(steamId, "achievements"),
		id: row.id,
		score: Math.max(1, score - ACHIEVEMENT_COST),
		title: row.name,
	}));

/** What needs no answer from the server: shown from the first letter on. */
export function localGroups(
	typed: string,
	viewer: SearchViewer | null,
	flags?: NavFlags
): FoundGroup[] {
	const words = typed.trim();
	if (!words) {
		return [];
	}
	// "What's new" and "What is Titan" are names of pages, not questions.
	const named = pageItems(words, viewer, flags);
	const query =
		(named[0]?.score ?? 0) >= MATCH.keyword ? words : askedFor(words);
	return [
		{
			items: query === words ? named : pageItems(query, viewer, flags),
			key: "pages",
			title: "Pages",
		},
		...(viewer
			? [
					{
						items: settingItems(query, viewer.staff),
						key: "settings",
						title: "Settings",
					},
					{
						items: viewer.steamId
							? achievementItems(query, viewer.steamId)
							: [],
						key: "achievements",
						title: "Achievements",
					},
				]
			: []),
	].filter((group) => group.items.length > 0);
}

/** The group of what the docs search found. */
export const DOCS_TITLE = "Docs";

/** Every group with a result, the best match first. */
export const foundGroups = (
	local: readonly FoundGroup[],
	sections: readonly SearchSection[],
	docs: readonly DocsResult[]
): FoundGroup[] =>
	bestGroupsFirst<FoundGroup>(
		[
			...local,
			// Before the posts and patch notes that fit as well (#2320).
			{ items: [...docs], key: "docs", title: DOCS_TITLE },
			...sections,
		].filter((group) => group.items.length > 0)
	);

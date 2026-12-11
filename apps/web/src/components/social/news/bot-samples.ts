// Layout-only samples for the news bot skeletons (Skullet measures them while
// the real data loads; they are never shown). No pictures, so nothing loads
// an image: the drawn bot mark stands in.
import type { BotProfile, NewsBotSummary, NewsPost, NewsPrefs } from "./types";

const bot = (slug: string, name: string): NewsBotSummary => ({
	id: `sample-bot-${slug}`,
	name,
	picture: null,
	slug,
});

const NEWS_BOT = bot("sample-news", "Game news");

const HEADLINES = [
	{
		excerpt:
			"Balance changes for several weapons and a fix for a crash on load.",
		title: "Patch notes for the latest game update",
	},
	{
		excerpt: "A community event runs all weekend with new maps in rotation.",
		title: "Weekend community event announced",
	},
	{
		excerpt: "Servers will restart for a short maintenance window tonight.",
		title: "Scheduled maintenance tonight",
	},
];

const at = (hoursAgo: number) =>
	new Date(Date.UTC(2026, 11, 10, 12) - hoursAgo * 3_600_000).toISOString();

const SAMPLE_POSTS: NewsPost[] = HEADLINES.map((headline, i) => ({
	author: null,
	canDelete: false,
	canEdit: false,
	canModerate: false,
	canReport: false,
	commentCount: 2 + i,
	createdAt: at(6 + i * 20),
	deleted: 0,
	editedAt: null,
	event: null,
	html: "",
	id: `sample-news-post-${i}`,
	kind: "news",
	likeCount: 5 + i * 2,
	liked: false,
	message: "",
	news: {
		bot: NEWS_BOT,
		excerpt: headline.excerpt,
		link: `https://news.example.com/${i}`,
		picture: null,
		publishedAt: at(6 + i * 20),
		title: headline.title,
	},
	subscribed: false,
}));

/** A bot's profile with its latest posts. */
export const SAMPLE_BOT_PROFILE: BotProfile = {
	about: "Game updates, events and patch notes.",
	bot: NEWS_BOT,
	canManage: false,
	dailyCap: 6,
	firstPostAt: at(24 * 48),
	latest: SAMPLE_POSTS,
	muted: false,
	postCount: 212,
	siteUrl: "https://news.example.com",
	status: "active",
};

/** A player's news choices with two muted bots. */
export const SAMPLE_NEWS_PREFS: NewsPrefs = {
	hideAll: false,
	muted: [
		bot("sample-status", "Server status"),
		bot("sample-maps", "Map makers"),
	],
};

// Sample data for the news bots preview (/rss-bots-preview). Made-up bots,
// sources, headlines and players: nothing here comes from a real publisher.
import type { Me } from "@/lib/types";

import type { AuthorSummary, FeedComment, FeedPost } from "../types";
import type { BotProfile, NewsBotSummary, NewsItem } from "./types";

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;

const bot = (
	slug: string,
	name: string,
	picture: string | null
): NewsBotSummary => ({ id: `bot-${slug}`, name, picture, slug });

export const TF2_BOT = bot(
	"sample-tf2-news",
	"Sample: TF2 news",
	"/demo/news/bot-tf2.svg"
);
export const STATUS_BOT = bot(
	"sample-server-status",
	"Sample: Server status",
	"/demo/news/bot-status.svg"
);
/** No picture: shows the drawn bot mark. */
export const MAPS_BOT = bot("sample-map-makers", "Sample: Map makers", null);

export const SAMPLE_BOTS = [TF2_BOT, STATUS_BOT, MAPS_BOT];

type BotFacts = Pick<
	BotProfile,
	"about" | "dailyCap" | "postCount" | "siteUrl" | "status"
> & { firstPostDaysAgo: number };

export const BOT_FACTS: Record<string, BotFacts> = {
	[MAPS_BOT.id]: {
		about: "Sample source. Notes from people who build maps for the servers.",
		dailyCap: 3,
		firstPostDaysAgo: 9,
		postCount: 14,
		siteUrl: "https://maps.example.org",
		status: "paused",
	},
	[STATUS_BOT.id]: {
		about: "Sample source. Maintenance and outage notices for the servers.",
		dailyCap: 12,
		firstPostDaysAgo: 48,
		postCount: 131,
		siteUrl: "https://status.example.net",
		status: "active",
	},
	[TF2_BOT.id]: {
		about: "Sample source. Game updates, events and patch notes.",
		dailyCap: 6,
		firstPostDaysAgo: 48,
		postCount: 212,
		siteUrl: "https://news.example.com",
		status: "active",
	},
};

const player = (index: number, name: string, level: number): AuthorSummary => ({
	avatar: `/demo/avatars/0${index}.svg`,
	badge: null,
	id: `sample-player-${index}`,
	legacyId: null,
	level,
	name,
	nameColor: "",
	plus: false,
	role: "user",
	steamId: `7656119800000000${index}`,
	username: null,
});

const MIKA = player(1, "Mika", 41);
const DAN = player(2, "Dustbowl Dan", 17);
const UNA = player(3, "Ubersaw Una", 63);
/** The signed-in sample player. */
export const VIEWER_AUTHOR = player(5, "Heavy Lunch", 28);

export const SAMPLE_VIEWER: Me = {
	balances: { credits: 420_000, gems: 180, luckycoins: 0, tokens: 0 },
	level: VIEWER_AUTHOR.level,
	plus: false,
	profile: null,
	seenBadges: [],
	unreadNotifications: 0,
	unviewedNotifications: 0,
	user: {
		id: VIEWER_AUTHOR.id,
		image: VIEWER_AUTHOR.avatar,
		name: VIEWER_AUTHOR.name,
		role: "user",
		steamId: VIEWER_AUTHOR.steamId,
	},
};

type Row =
	| { at: number; by: AuthorSummary; text: string; likes: number }
	| { at: number; item: Omit<NewsItem, "publishedAt">; likes: number }
	| { at: number; raid: true };

const news = (
	by: NewsBotSummary,
	path: string,
	title: string,
	excerpt: string,
	picture: string | null = null
): Omit<NewsItem, "publishedAt"> => ({
	bot: by,
	excerpt,
	link: `${BOT_FACTS[by.id]?.siteUrl}/${path}`,
	picture,
	title,
});

/** Minutes ago, newest first. Rows 7 to 10 are four news posts in a row. */
const ROWS: Row[] = [
	{ at: 4, by: MIKA, likes: 3, text: "Anyone up for dodgeball tonight?" },
	{
		at: 12,
		item: news(
			TF2_BOT,
			"winter-crates",
			"Winter crates arrive next week",
			"Sample text. The made-up winter update brings twelve new cosmetics, a snow version of a classic payload map and a week of double drops. Crates start dropping on Monday and open with any key you already own, so there is no need to buy a new one.",
			"/demo/news/pic-crate.svg"
		),
		likes: 9,
	},
	{
		at: 25,
		by: DAN,
		likes: 1,
		text: "Finally unboxed the hat I wanted. Took 14 crates.",
	},
	{
		at: 31,
		item: news(
			STATUS_BOT,
			"eu-2-back",
			"EU 2 is back online after maintenance",
			"Sample text. The planned maintenance finished 20 minutes early. All maps are back in rotation."
		),
		likes: 2,
	},
	{ at: 44, raid: true },
	{ at: 58, by: UNA, likes: 6, text: "Medic mains, where are you? EU 1 now." },
	{
		at: 70,
		item: news(
			TF2_BOT,
			"rocket-jump-fix",
			"Patch notes: rocket jump height fixed on three maps",
			"Sample text. A rounding error made some jumps a little lower than they should be."
		),
		likes: 4,
	},
	{
		at: 82,
		item: news(
			MAPS_BOT,
			"night-maps",
			"How to light a night map without losing frames",
			"Sample text. Fewer, larger lights and one fog colour go a long way."
		),
		likes: 0,
	},
	{
		at: 95,
		item: news(
			STATUS_BOT,
			"us-east-maintenance",
			"Planned maintenance on US East, Thursday 03:00 UTC",
			"Sample text. Expect about 30 minutes of downtime while the machines move to new hardware.",
			"/demo/news/pic-racks.svg"
		),
		likes: 1,
	},
	{
		at: 110,
		item: news(
			TF2_BOT,
			"double-drops",
			"Weekend event: double drops on payload maps",
			"Sample text. From Friday evening to Monday morning, every payload round counts twice."
		),
		likes: 7,
	},
	{ at: 180, by: MIKA, likes: 2, text: "gg to everyone on that last round." },
	{
		at: 240,
		item: news(
			MAPS_BOT,
			"sawmill-test",
			"New map in testing: a sawmill with two control points",
			"Sample text. The first public test runs this weekend. Bring a team of six and tell the makers where you got stuck.",
			"/demo/news/pic-map.svg"
		),
		likes: 5,
	},
	{
		at: 300,
		item: news(
			STATUS_BOT,
			"asia-1-outage",
			"Short outage on Asia 1 resolved",
			"Sample text. A network fault dropped players for about four minutes."
		),
		likes: 0,
	},
	{ at: 360, by: DAN, likes: 0, text: "Selling two spare keys, message me." },
];

const base = (index: number, at: number, now: number): FeedPost => ({
	author: null,
	canDelete: false,
	canEdit: false,
	canModerate: false,
	canReport: true,
	commentCount: 0,
	createdAt: new Date(now - at * MINUTE_MS).toISOString(),
	deleted: 0,
	editedAt: null,
	event: null,
	html: "",
	id: `sample-${String(index + 1).padStart(2, "0")}`,
	kind: "user",
	likeCount: 0,
	liked: false,
	message: "",
	news: null,
	subscribed: false,
});

/** The whole sample feed, newest first. */
export function sampleFeed(now: number): FeedPost[] {
	return ROWS.map((row, index) => {
		const post = base(index, row.at, now);
		if ("raid" in row) {
			return {
				...post,
				event: {
					href: "/raids",
					icon: "raid",
					subtitle: "Sample event. A raid started on EU 1.",
					title: "Daily raid",
				},
				kind: "daily_raid",
			};
		}
		if ("item" in row) {
			return {
				...post,
				kind: "news",
				likeCount: row.likes,
				message: row.item.title,
				news: { ...row.item, publishedAt: post.createdAt },
			};
		}
		return {
			...post,
			author: row.by,
			html: `<p>${row.text}</p>`,
			likeCount: row.likes,
			message: row.text,
		};
	});
}

const comment = (
	postId: string,
	index: number,
	author: AuthorSummary,
	text: string,
	at: number
): FeedComment => ({
	author,
	byPostAuthor: false,
	canDelete: false,
	canReport: true,
	createdAt: new Date(at).toISOString(),
	html: `<p>${text}</p>`,
	id: `${postId}-c${index}`,
	likeCount: index === 0 ? 2 : 0,
	liked: false,
	likedByPostAuthor: false,
	message: text,
	postId,
});

/** Replies under the first news post, so the thread has something in it. */
export function sampleComments(now: number): Record<string, FeedComment[]> {
	const id = "sample-02";
	return {
		[id]: [
			comment(id, 0, UNA, "Any key works? Nice.", now - 9 * MINUTE_MS),
			comment(id, 1, MIKA, "Snow payload, finally.", now - 6 * MINUTE_MS),
		],
	};
}

export const firstPostAt = (botId: string, now: number): string | null => {
	const facts = BOT_FACTS[botId];
	return facts
		? new Date(now - facts.firstPostDaysAgo * DAY_MS).toISOString()
		: null;
};

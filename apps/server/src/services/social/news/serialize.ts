// The `news` part of a feed post (kind "news") and the bot summary DTO.

import type { NewsBotSummary, NewsItem } from "@hype/contracts/news";
import { type mongoose, NewsBotModel } from "@hype/db";
import { createdIsoOf } from "@hype/db/lib/created-at";

type ObjectIdT = mongoose.Types.ObjectId;

export interface BotLean {
	_id: ObjectIdT;
	name: string;
	picture?: string | null;
	slug: string;
}

export const BOT_SUMMARY_FIELDS = "name picture slug";

export const toBotSummary = (bot: BotLean): NewsBotSummary => ({
	id: String(bot._id),
	name: bot.name,
	picture: bot.picture ?? null,
	slug: bot.slug,
});

/** Bots by id (one query). */
export async function loadBots(
	ids: readonly ObjectIdT[]
): Promise<Map<string, NewsBotSummary>> {
	if (ids.length === 0) {
		return new Map();
	}
	const bots = await NewsBotModel.find({ _id: { $in: ids } })
		.select(BOT_SUMMARY_FIELDS)
		.lean<BotLean[]>();
	return new Map(bots.map((b) => [String(b._id), toBotSummary(b)]));
}

interface NewsPostLean {
	_id: ObjectIdT;
	botId?: ObjectIdT | null;
	createdAt: Date;
	kind: string;
	payload?: unknown;
}

const str = (value: unknown): string =>
	typeof value === "string" ? value : "";

/** The stored item of a news post as the client's `NewsItem`. */
export function toNewsItem(post: NewsPostLean, bot: NewsBotSummary): NewsItem {
	const p = (post.payload ?? {}) as Record<string, unknown>;
	return {
		bot,
		excerpt: str(p.excerpt),
		link: str(p.link),
		picture: typeof p.picture === "string" ? p.picture : null,
		publishedAt: str(p.publishedAt) || createdIsoOf(post),
		title: str(p.title),
	};
}

/** `news` for every news post in the page, keyed by post id. */
export async function loadNewsItems(
	posts: readonly NewsPostLean[]
): Promise<Map<string, NewsItem>> {
	const news = posts.filter((p) => p.kind === "news" && p.botId);
	const bots = await loadBots(news.map((p) => p.botId as ObjectIdT));
	const out = new Map<string, NewsItem>();
	for (const post of news) {
		const bot = bots.get(String(post.botId));
		if (bot) {
			out.set(String(post._id), toNewsItem(post, bot));
		}
	}
	return out;
}

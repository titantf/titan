// The preview's stand-in for the social API: answers the feed, like, reply,
// mute and news settings addresses from sample data held in memory, so the
// real feed and post card can be tried by hand without a server. Dev preview
// only. The rules it follows are the ones the server should follow.
import type { FeedComment, FeedPage, FeedPost } from "../types";
import { showsInFeed } from "./news-logic";
import {
	BOT_FACTS,
	firstPostAt,
	SAMPLE_BOTS,
	sampleComments,
	sampleFeed,
	VIEWER_AUTHOR,
} from "./sample-news";
import type { BotProfile, FeedScope, NewsPost, NewsPrefs } from "./types";

export interface SampleOptions {
	hideAll?: boolean;
	mutedBotIds?: string[];
	/** A feed where no bot has posted yet. */
	noNews?: boolean;
	signedIn: boolean;
}

interface Answer {
	body: unknown;
	status: number;
}

const ok = (body: unknown): Answer => ({ body, status: 200 });
const fail = (status: number, code: string, message: string): Answer => ({
	body: { error: { code, message } },
	status,
});
const SIGN_IN = fail(401, "UNAUTHORIZED", "Sign in with Steam first.");

const ESCAPES: Record<string, string> = {
	'"': "&quot;",
	"&": "&amp;",
	"<": "&lt;",
	">": "&gt;",
};
const escapeHtml = (text: string) =>
	text.replace(/[&<>"]/gu, (char) => ESCAPES[char] ?? char);

const isNews = (post: FeedPost): post is NewsPost => Boolean(post.news);

const POST_PATH =
	/^\/api\/social\/posts\/(?<postId>[^/]+)\/(?<action>like|comments|subscription)$/u;
const POST_ONLY = /^\/api\/social\/posts\/(?:[^/]+)$/u;
const COMMENT_LIKE = /^\/api\/social\/comments\/(?:[^/]+)\/like$/u;
const BOT_MUTE = /^\/api\/social\/bots\/(?<botId>[^/]+)\/mute$/u;
const BOT_PATH = /^\/api\/social\/bots\/(?<botId>[^/]+)$/u;

/** One in-memory copy of the sample, with the changes made on the page. */
export function createSampleApi(now: number, options: SampleOptions) {
	let posts = sampleFeed(now)
		.filter((post) => !(options.noNews && post.news))
		.map((post) => (options.signedIn ? post : { ...post, canReport: false }));
	const comments = sampleComments(now);
	const prefs: NewsPrefs = {
		hideAll: options.hideAll ?? false,
		muted: SAMPLE_BOTS.filter((b) => options.mutedBotIds?.includes(b.id)),
	};
	/** Daily tasks pay once: a like on a player's post, a reply anywhere. */
	const paid = { comment: false, like: false };

	const patch = (id: string, change: (post: FeedPost) => FeedPost) => {
		posts = posts.map((post) => (post.id === id ? change(post) : post));
		return posts.find((post) => post.id === id);
	};

	const feed = (params: URLSearchParams): FeedPage => {
		if (params.has("after")) {
			return { items: [], nextCursor: null };
		}
		const scope = (params.get("scope") ?? "all") as FeedScope;
		return {
			items: posts.filter((post) => showsInFeed(post, scope, prefs)),
			nextCursor: null,
		};
	};

	const like = (id: string, liked: boolean): Answer => {
		const post = patch(id, (p) =>
			p.liked === liked
				? p
				: { ...p, likeCount: p.likeCount + (liked ? 1 : -1), liked }
		);
		if (!post) {
			return fail(404, "NOT_FOUND", "Post not found");
		}
		// Nobody wrote a news post: its likes never pay the daily task.
		const pays = liked && !post.news && !paid.like;
		if (pays) {
			paid.like = true;
		}
		return ok({
			likeCount: post.likeCount,
			liked: post.liked,
			reward: pays ? { gems: 1, task: "like" } : null,
		});
	};

	const addComment = (id: string, content: string): Answer => {
		const list = comments[id] ?? [];
		const created: FeedComment = {
			author: VIEWER_AUTHOR,
			byPostAuthor: false,
			canDelete: true,
			canReport: false,
			createdAt: new Date().toISOString(),
			html: `<p>${escapeHtml(content)}</p>`,
			id: `${id}-c${list.length}-${Date.now()}`,
			likeCount: 0,
			liked: false,
			likedByPostAuthor: false,
			message: content,
			postId: id,
		};
		comments[id] = [...list, created];
		patch(id, (p) => ({ ...p, commentCount: p.commentCount + 1 }));
		const pays = !paid.comment;
		paid.comment = true;
		return ok({
			comment: created,
			reward: pays ? { gems: 3, task: "comment" } : null,
		});
	};

	const addPost = (content: string): Answer => {
		const created: FeedPost = {
			...(posts[0] as FeedPost),
			author: VIEWER_AUTHOR,
			canDelete: true,
			canReport: false,
			commentCount: 0,
			createdAt: new Date().toISOString(),
			event: null,
			html: `<p>${escapeHtml(content)}</p>`,
			id: `sample-new-${posts.length}`,
			kind: "user",
			likeCount: 0,
			liked: false,
			message: content,
			news: null,
		};
		posts = [created, ...posts];
		return ok({ post: created, reward: null });
	};

	const profile = (slug: string): Answer => {
		const bot = SAMPLE_BOTS.find((b) => b.slug === slug);
		const facts = bot ? BOT_FACTS[bot.id] : undefined;
		if (!(bot && facts)) {
			return fail(404, "NOT_FOUND", "Bot not found");
		}
		const body: BotProfile = {
			about: facts.about,
			bot,
			canManage: false,
			dailyCap: facts.dailyCap,
			firstPostAt: firstPostAt(bot.id, now),
			latest: posts.filter(isNews).filter((p) => p.news.bot.id === bot.id),
			muted: prefs.muted.some((b) => b.id === bot.id),
			postCount: facts.postCount,
			siteUrl: facts.siteUrl,
			status: facts.status,
		};
		return ok(body);
	};

	const mute = (botId: string, muted: boolean): Answer => {
		const bot = SAMPLE_BOTS.find((b) => b.id === botId);
		if (!bot) {
			return fail(404, "NOT_FOUND", "Bot not found");
		}
		prefs.muted = prefs.muted.filter((b) => b.id !== botId);
		if (muted) {
			prefs.muted.push(bot);
		}
		return ok({ muted });
	};

	const postRoute = (
		method: string,
		[, id = "", part = ""]: RegExpExecArray,
		body: Record<string, unknown>
	): Answer => {
		if (part === "comments" && method === "GET") {
			return ok({ items: comments[id] ?? [] });
		}
		if (!options.signedIn) {
			return SIGN_IN;
		}
		if (part === "like") {
			return like(id, Boolean(body.liked));
		}
		if (part === "comments") {
			return addComment(id, String(body.content ?? ""));
		}
		const subscribed = Boolean(body.subscribed);
		patch(id, (p) => ({ ...p, subscribed }));
		return ok({ subscribed });
	};

	type Body = Record<string, unknown>;

	const postsRoute = (method: string, path: string, body: Body) => {
		const post = POST_PATH.exec(path);
		if (post) {
			return postRoute(method, post, body);
		}
		if (POST_ONLY.test(path) && method === "DELETE") {
			return ok({ ok: true });
		}
		if (path === "/api/social/posts" && method === "POST") {
			return options.signedIn ? addPost(String(body.content ?? "")) : SIGN_IN;
		}
		if (COMMENT_LIKE.test(path)) {
			const liked = Boolean(body.liked);
			return ok({ likeCount: liked ? 1 : 0, liked, reward: null });
		}
		return null;
	};

	const botsRoute = (path: string, body: Body) => {
		const muted = BOT_MUTE.exec(path);
		if (muted) {
			return options.signedIn
				? mute(muted[1] ?? "", Boolean(body.muted))
				: SIGN_IN;
		}
		const bot = BOT_PATH.exec(path);
		return bot ? profile(bot[1] ?? "") : null;
	};

	/** The answer for one request, or null when it is not a sample address. */
	return (method: string, url: URL, body: Body): Answer | null => {
		const path = url.pathname;
		if (path === "/api/social/feed") {
			return ok(feed(url.searchParams));
		}
		if (path === "/api/social/news/prefs") {
			if (method === "PATCH") {
				prefs.hideAll = Boolean(body.hideAll);
			}
			return ok({ ...prefs, muted: [...prefs.muted] });
		}
		return postsRoute(method, path, body) ?? botsRoute(path, body);
	};
}

export type SampleApi = ReturnType<typeof createSampleApi>;

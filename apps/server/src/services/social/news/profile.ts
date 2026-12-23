// A news bot's small public profile (/bots/<slug>): what it is, where it
// reads, how much it posts and its latest posts.

import { hasRole } from "@hype/auth";
import type { BotProfileOf, BotStatus } from "@hype/contracts/news";
import { DELETED, NewsBotModel, NewsFeedModel, PostModel } from "@hype/db";

import { shownRole } from "../../../lib/staff-buttons";
import { socialNotFound } from "../errors";
import {
	type FeedPost,
	POST_FIELDS,
	type PostLean,
	serializePosts,
} from "../posts";
import type { Viewer } from "../viewer";
import { loadNewsPrefs } from "./prefs";
import { toBotSummary } from "./serialize";

/** Latest posts a profile lists. */
export const PROFILE_LATEST = 10;

/** Profile addresses are lower-case words joined by hyphens. */
export const BOT_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export type BotProfile = BotProfileOf<FeedPost>;

/** GET /bots/:slug. 404 for an unknown slug. */
export async function getBotProfile(
	slug: string,
	viewer: Viewer | null
): Promise<BotProfile> {
	const bot = BOT_SLUG.test(slug)
		? await NewsBotModel.findOne({ slug }).lean()
		: null;
	if (!bot) {
		throw socialNotFound("News bot not found");
	}
	const visible = {
		botId: bot._id,
		deleted: DELETED.visible,
		kind: "news" as const,
	};
	const [feed, postCount, first, latest, prefs] = await Promise.all([
		NewsFeedModel.findOne({ botId: bot._id }).select("dailyCap paused").lean(),
		PostModel.countDocuments(visible),
		PostModel.findOne(visible)
			.sort({ createdAt: 1, _id: 1 })
			.select("createdAt")
			.lean(),
		PostModel.find(visible)
			.sort({ createdAt: -1, _id: -1 })
			.limit(PROFILE_LATEST)
			.select(POST_FIELDS)
			.lean<PostLean[]>(),
		loadNewsPrefs(viewer?.id ?? null),
	]);
	let status: BotStatus = "ended";
	if (feed) {
		status = feed.paused ? "paused" : "active";
	}
	return {
		about: bot.about ?? "",
		bot: toBotSummary(bot),
		canManage: hasRole(shownRole(viewer?.role), "admin"),
		dailyCap: feed?.dailyCap ?? 0,
		firstPostAt: first ? first.createdAt.toISOString() : null,
		latest: await serializePosts(latest, viewer),
		muted: prefs.mutedBotIds.some((id) => id.equals(bot._id)),
		postCount,
		siteUrl: bot.siteUrl ?? "",
		status,
	};
}

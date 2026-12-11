// A player's news choices: hide every news post, or mute bots one by one.
// Both win over every feed scope. The feed reads them through
// `newsFeedFilter`, so a muted bot's posts never leave the server.
import type { FeedScope, NewsPrefs } from "@hype/contracts/news";
import { NEWS_MUTE_MAX } from "@hype/contracts/news";
import { mongoose, NewsBotModel, NewsPrefsModel } from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";

import { SocialError, socialNotFound } from "../errors";
import type { BotLean } from "./serialize";
import { BOT_SUMMARY_FIELDS, toBotSummary } from "./serialize";

const { ObjectId } = mongoose.Types;
type ObjectIdT = mongoose.Types.ObjectId;

export interface StoredPrefs {
	hideAll: boolean;
	mutedBotIds: ObjectIdT[];
}

const NO_PREFS: StoredPrefs = { hideAll: false, mutedBotIds: [] };

/** The stored choices of a player (defaults for a signed-out viewer). */
export async function loadNewsPrefs(
	userId: string | null
): Promise<StoredPrefs> {
	if (!userId) {
		return NO_PREFS;
	}
	const doc = await NewsPrefsModel.findOne({ userId: new ObjectId(userId) })
		.select("hideAll mutedBotIds")
		.lean();
	return doc
		? { hideAll: Boolean(doc.hideAll), mutedBotIds: doc.mutedBotIds ?? [] }
		: NO_PREFS;
}

/**
 * The part of the feed query that scope and choices decide. "users" is what
 * players wrote, "news" only bot posts; hide-all and muted bots win over
 * every scope (a hidden News scope is empty).
 */
export function newsFeedFilter(
	scope: FeedScope,
	prefs: StoredPrefs
): Record<string, unknown> {
	if (scope === "users") {
		return { kind: "user" };
	}
	if (scope === "news" && prefs.hideAll) {
		return { _id: { $exists: false } };
	}
	const filter: Record<string, unknown> =
		scope === "news" ? { kind: "news" } : {};
	if (prefs.hideAll) {
		filter.kind = { $ne: "news" };
	}
	if (prefs.mutedBotIds.length > 0) {
		// Posts without a bot have no `botId`, and `$nin` keeps them.
		filter.botId = { $nin: prefs.mutedBotIds };
	}
	return filter;
}

/** GET /news/prefs: the choices with the muted bots as summaries. */
export async function getNewsPrefs(userId: string): Promise<NewsPrefs> {
	const prefs = await loadNewsPrefs(userId);
	const bots = prefs.mutedBotIds.length
		? await NewsBotModel.find({ _id: { $in: prefs.mutedBotIds } })
				.select(BOT_SUMMARY_FIELDS)
				.sort({ name: 1 })
				.lean<BotLean[]>()
		: [];
	return { hideAll: prefs.hideAll, muted: bots.map(toBotSummary) };
}

/** PATCH /news/prefs { hideAll }. */
export async function setHideAllNews(
	userId: string,
	hideAll: boolean
): Promise<NewsPrefs> {
	await NewsPrefsModel.updateOne(
		{ userId: new ObjectId(userId) },
		{ $set: { hideAll } },
		{ upsert: true }
	);
	return getNewsPrefs(userId);
}

const muteLimit = () =>
	new SocialError(
		409,
		"MUTE_LIMIT",
		`You can mute at most ${NEWS_MUTE_MAX} news bots. Unmute one first, or hide all news.`
	);

/**
 * PUT /bots/:id/mute { muted }: idempotent. The bot must exist (an ended bot
 * can still be muted: its old posts stay in the feed). At most
 * `NEWS_MUTE_MAX` bots per player.
 */
export async function setBotMuted(
	userId: string,
	botId: string,
	muted: boolean
): Promise<{ muted: boolean }> {
	const bot = new ObjectId(botId);
	const user = new ObjectId(userId);
	if (!muted) {
		await NewsPrefsModel.updateOne(
			{ userId: user },
			{ $pull: { mutedBotIds: bot } }
		);
		return { muted: false };
	}
	if (!(await NewsBotModel.exists({ _id: bot }))) {
		throw socialNotFound("News bot not found");
	}
	try {
		// Matches only while there is room (or the bot is already muted);
		// a full list falls through to the upsert, which the unique userId refuses.
		await NewsPrefsModel.updateOne(
			{
				$or: [
					{ [`mutedBotIds.${NEWS_MUTE_MAX - 1}`]: { $exists: false } },
					{ mutedBotIds: bot },
				],
				userId: user,
			},
			{ $addToSet: { mutedBotIds: bot } },
			{ upsert: true }
		);
	} catch (error) {
		if (isDuplicateKeyError(error)) {
			throw muteLimit();
		}
		throw error;
	}
	return { muted: true };
}

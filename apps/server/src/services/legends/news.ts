// News of Defeat the 7 Legends (#775): a phase change, an order filled or
// missed, the vote's result and the final blow become one `LegendNews` line
// (the game plugin prints the recent ones), a card in the Discord events
// channel and, when it is worth a post, a post of the site's "Return of the
// Legends" news bot in the feed. A line's key makes it once.
import { plainPlayerName } from "@hype/contracts/colour-codes";
import { PRIVATE_PLAYER_NAME } from "@hype/contracts/item-history";
import {
	LEGEND_NUMERALS,
	LEGEND_PHASE_INFO,
	type LegendPhase,
} from "@hype/contracts/legends-hunt";
import {
	LegendNewsModel,
	type mongoose,
	NewsBotModel,
	PostModel,
	ProfileModel,
} from "@hype/db";

import { loadProfileCards } from "../core/user-cards";
import { cardMessage } from "../discord-feeds/card";
import { type PostDeps, postToFeed } from "../discord-feeds/post";
import { discordText } from "../discord-feeds/text";
import { logGameError } from "../game/core/log";
import { publishSystemPost } from "../social/system-posts";

type Id = mongoose.Types.ObjectId;

/** The update page, where every line links. */
export const LEGENDS_PAGE = "/return-of-the-legends";
const BOT_SLUG = "return-of-the-legends";

/** "Legend I · Jun" (the plugin's title). */
export function legendTitle(boss: { name: string; slot: number }): string {
	return `Legend ${LEGEND_NUMERALS[boss.slot - 1] ?? "I"} · ${boss.name}`;
}

/* ---------------------------------- news ---------------------------------- */

let botId: Id | null = null;

/** The site's "Return of the Legends" news bot (made once). */
async function legendsBot(): Promise<Id> {
	if (botId) {
		return botId;
	}
	const bot = await NewsBotModel.findOneAndUpdate(
		{ slug: BOT_SLUG },
		{
			$setOnInsert: {
				about:
					"Defeat the 7 Legends: phases, orders, the vote and final blows.",
				name: "Return of the Legends",
				siteUrl: "https://titan.tf",
				slug: BOT_SLUG,
			},
		},
		{ returnDocument: "after", projection: { _id: 1 }, upsert: true }
	).lean<{ _id: Id }>();
	botId = bot?._id ?? null;
	if (!botId) {
		throw new Error("legends news bot missing");
	}
	return botId;
}

export interface LegendNewsLine {
	/** Unique per thing that happened. */
	key: string;
	/** Also a post in the site's feed. */
	site: boolean;
	text: string;
	title: string;
}

/** The line in the site's feed. */
const sitePost = (bot: Id, line: LegendNewsLine, now: Date) => ({
	botId: bot,
	createdAt: now,
	kind: "news" as const,
	payload: {
		excerpt: line.text,
		link: `https://titan.tf${LEGENDS_PAGE}`,
		picture: null,
		publishedAt: now.toISOString(),
		title: line.title,
	},
	updatedAt: now,
});

/**
 * Saves the Discord post, the feed post when `site`, and what `note` writes in
 * one transaction, then sends the Discord post. False: told before.
 */
async function postLine(
	line: LegendNewsLine,
	now: Date,
	deps: PostDeps,
	note?: (session: mongoose.ClientSession) => Promise<unknown>
): Promise<boolean> {
	const bot = line.site ? await legendsBot() : null;
	const result = await postToFeed(
		"events",
		`legends:${line.key}`,
		cardMessage({
			author: "Return of the Legends",
			description: discordText(line.text, 600),
			timestamp: now,
			title: discordText(line.title, 256),
			url: LEGENDS_PAGE,
		}),
		{
			claim: async (session) => {
				await note?.(session);
				if (bot) {
					await PostModel.create([sitePost(bot, line, now)], { session });
				}
				return true;
			},
		},
		deps
	);
	return result !== "duplicate";
}

/**
 * Store a news line once (the plugin prints it) and post it to Discord and,
 * when `site`, the site's feed. False when the line was already there. When it
 * throws nothing was stored, so a second call tells it.
 */
export async function postLegendNews(
	line: LegendNewsLine,
	now: Date = new Date(),
	deps: PostDeps = {}
): Promise<boolean> {
	return await postLine(line, now, deps, (session) =>
		LegendNewsModel.create([{ at: now, key: line.key, text: line.text }], {
			session,
		})
	);
}

/**
 * Post a line to Discord and, when `site`, the site's feed only (a heal
 * line: the plugin prints heals from their own list, not from the news).
 * Feeds never fail the caller.
 */
export async function postLegendFeeds(
	line: LegendNewsLine,
	now: Date = new Date()
): Promise<void> {
	try {
		await postLine(line, now, {});
	} catch (error) {
		logGameError("[legends] news failed", error);
	}
}

/** News of a phase reached (from the fold). */
export async function announcePhase(
	boss: { _id: Id; name: string; slot: number },
	phase: LegendPhase
): Promise<void> {
	const info = LEGEND_PHASE_INFO[phase];
	const title = `${legendTitle(boss)}: ${info.label}`;
	await postLegendNews({
		key: `${String(boss._id)}:phase:${phase}`,
		site: true,
		text: `${legendTitle(boss)} enters its ${info.label.toLowerCase()} phase. ${info.text}`,
		title,
	});
}

/**
 * The feed post of a fallen legend, which is also the line on every server
 * (#163). `winner` is null for a player with a private profile.
 */
async function postLegendFall(
	legend: string,
	winner: { name: string; steamId: string } | null
): Promise<void> {
	try {
		await publishSystemPost("legend_defeated", {
			legend,
			...(winner && {
				winnerName: winner.name,
				winnerSteamId: winner.steamId,
			}),
		});
	} catch (error) {
		logGameError("[legends] post of a fallen legend failed", error);
	}
}

/** Who landed the final blow, for a line that everybody reads. */
async function blowBy(
	steamId: string
): Promise<{ hidden: boolean; name: string }> {
	const [cards, hidden] = await Promise.all([
		loadProfileCards([steamId], { by: "steamId" }),
		ProfileModel.exists({ "settings.privateProfile": true, steamId }),
	]);
	return hidden
		? { hidden: true, name: PRIVATE_PLAYER_NAME }
		: {
				hidden: false,
				name: plainPlayerName(cards.get(steamId)?.name) || "a player",
			};
}

/** News of the final blow (from the fold). A private profile is not named. */
export async function announceFinalBlow(
	boss: { _id: Id; name: string; slot: number },
	steamId: string | null
): Promise<void> {
	const who = steamId ? await blowBy(steamId) : null;
	const legend = legendTitle(boss);
	const fresh = await postLegendNews({
		key: `${String(boss._id)}:beaten`,
		// Its post is one of its own, below.
		site: false,
		text: who
			? `${legend} has fallen! Final blow: ${who.name}.`
			: `${legend} has fallen!`,
		title: `${legend} has fallen`,
	});
	if (fresh) {
		await postLegendFall(
			legend,
			steamId && who && !who.hidden ? { name: who.name, steamId } : null
		);
	}
}

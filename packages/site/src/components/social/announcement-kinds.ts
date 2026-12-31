// Which feed posts are announcements, and how each one is dressed. Pure data
// and text helpers (no React): the banner in announcement.tsx draws them.
//
// A system post arrives as `kind` plus a ready headline (`event`: title,
// subtitle, link). The server writes that headline for a plain post row; the
// helpers below take the few parts a banner shows on their own (a progress
// count, a trailing note) out of that text and never invent any.

/** The colour world and the picture of a banner (announce.css, one per name). */
export type AnnouncementTheme =
	| "challenge"
	| "challenge-done"
	| "raid"
	| "safe"
	| "safe-open"
	| "safe-boom"
	| "lottery"
	| "news"
	| "patch"
	| "giveaway"
	| "marriage"
	| "box"
	| "plus"
	| "party"
	| "rebirth"
	| "level"
	| "battlepass"
	| "achievement"
	| "title"
	| "rare-find"
	| "big-win"
	| "unusual"
	| "weapon"
	| "legend"
	| "trade"
	| "contract"
	| "thread"
	| "loadout"
	| "workshop"
	| "notice";

export interface AnnouncementStyle {
	/** What the button on the banner says. */
	action: string;
	/**
	 * Which line of the headline is the big one. "subtitle" where the server's
	 * title only says what happened ("A blog post was published") and the
	 * subtitle holds the name worth reading.
	 */
	big: "title" | "subtitle";
	/** The small line over the title: what kind of news this is. */
	label: string;
	/** Show the other line too. Off where the label already says it. */
	lead: boolean;
	theme: AnnouncementTheme;
	/**
	 * "banner": the big card, for news the whole site should see. "strip": one
	 * slim coloured line, for what happens many times a day (a pot growing, a
	 * player's donation), so the feed is not all banners.
	 */
	tier: "banner" | "strip";
}

type Extra = Partial<Pick<AnnouncementStyle, "big" | "lead">>;

const banner = (
	theme: AnnouncementTheme,
	label: string,
	action: string,
	extra: Extra = {}
): AnnouncementStyle => ({
	action,
	big: "title",
	label,
	lead: true,
	theme,
	tier: "banner",
	...extra,
});

const strip = (
	theme: AnnouncementTheme,
	label: string,
	action: string
): AnnouncementStyle => ({
	action,
	big: "title",
	label,
	lead: true,
	theme,
	tier: "strip",
});

/** The subtitle is the name; the title only says "a blog post was published". */
const NAMED: Extra = { big: "subtitle", lead: false };
/** The subtitle is the name and the title is worth keeping as the lead-in. */
const NAMED_WITH_LEAD: Extra = { big: "subtitle", lead: true };

const STYLES: Record<string, AnnouncementStyle> = {
	achievement: strip("achievement", "Achievement", "See flair"),
	advent_done: strip("box", "Advent calendar", "See the calendar"),
	anniversary: strip("marriage", "Wedding anniversary", "See the couples"),
	battlepass_done: banner(
		"battlepass",
		"Battle pass finished",
		"See the battle pass"
	),
	big_purchase: strip("plus", "Thank you", "See the shop"),
	birthday: strip("party", "Birthday", "Say happy birthday"),
	blog: banner("news", "Blog", "Read it", NAMED),
	bounty_head: strip("title", "Bounty collected", "See the bounties"),
	card_set_done: strip("rare-find", "Card set", "See the cards"),
	climb_best: strip("level", "Climb record", "See the Climb"),
	coinflip_win: banner("big-win", "Big coinflip", "See the coinflip"),
	collection_done: strip("rare-find", "Collection book", "See the collection"),
	community_challenge_completed: banner(
		"challenge-done",
		"Community goal reached",
		"See the goal",
		NAMED_WITH_LEAD
	),
	community_challenge_overtime: banner(
		"challenge",
		"Overtime",
		"Join in",
		NAMED_WITH_LEAD
	),
	community_challenge_started: banner(
		"challenge",
		"Community goal",
		"Join in",
		NAMED_WITH_LEAD
	),
	community_place: strip("contract", "Community goal", "See the goal"),
	contract_done: strip("contract", "Class contract", "See the contracts"),
	daily_raid: banner("raid", "Daily raid", "See the raid"),
	flair_unlocked: strip("achievement", "Flair unlocked", "See flair"),
	giveaway: banner(
		"giveaway",
		"Giveaway",
		"Enter the giveaway",
		NAMED_WITH_LEAD
	),
	guild_contract: strip("party", "Guild contracts", "See the guild"),
	guild_founded: strip("party", "New guild", "See the guild"),
	guild_joined: strip("party", "New member", "See the guild"),
	guild_owner: strip("party", "New owner", "See the guild"),
	guild_renamed: strip("party", "New name", "See the guild"),
	item_crafted: strip("rare-find", "Crafted item", "See the lab"),
	jackpot_win: banner("big-win", "Jackpot", "See the jackpot"),
	legend_defeated: banner("legend", "Legend defeated", "See the hunt"),
	level_up: strip("level", "Level milestone", "See the leaderboards"),
	lfg: strip("party", "Looking for players", "Join"),
	loadout_shared: strip("loadout", "Shared loadout", "See the loadout"),
	lottery_contribution: strip("lottery", "Lottery", "See the pot"),
	lottery_status: strip("lottery", "Lottery", "Get a ticket"),
	lottery_winner: banner("lottery", "Lottery draw", "See the lottery"),
	marriage: banner("marriage", "Just married", "See the couples"),
	medal_earned: strip("achievement", "Medal", "See the medals"),
	mission_done: banner("challenge-done", "Mission finished", "See the mission"),
	mystery_box: strip("box", "Bundle", "Take a look"),
	pack_done: strip("contract", "Challenge pack", "See the packs"),
	patch: banner("patch", "Patch notes", "Read the notes", NAMED),
	playtime: strip("level", "Playtime milestone", "See the leaderboard"),
	plus_donation: strip("plus", "Titan+", "See Plus"),
	rare_drop: strip("rare-find", "Rare find", "See the drops"),
	rebirth: banner("rebirth", "Rebirth", "About rebirths"),
	reputation: strip("trade", "Trade reputation", "See the player"),
	safe_exploded: banner("safe-boom", "Break the safe", "See the next safe"),
	safe_new: banner("safe", "Break the safe", "Try a code"),
	safe_status: strip("safe", "Break the safe", "Try a code"),
	safe_unlocked: banner("safe-open", "Break the safe", "See the safe"),
	santa_opened: strip("box", "Secret Santa gift", "See Secret Santa"),
	screenshot_shared: banner("news", "New screenshot", "See the screenshot"),
	season_place: banner("challenge-done", "Season result", "See the season"),
	season_top: banner(
		"challenge-done",
		"Season results",
		"See the season",
		NAMED_WITH_LEAD
	),
	secret_santa: banner("giveaway", "Secret Santa", "Join Secret Santa"),
	thread_new: strip("thread", "New thread", "Read it"),
	title_won: strip("title", "Title won", "See the titles"),
	tournament_top: banner(
		"challenge-done",
		"Tournament results",
		"See the results",
		NAMED_WITH_LEAD
	),
	trade_posted: strip("trade", "New trade", "See the trade"),
	trade_sold: strip("trade", "Trade completed", "See the trades"),
	unusual_drop: banner("unusual", "Unusual find", "See the drops"),
	vote_accepted: strip("workshop", "Vote accepted", "See the vote"),
	weapon_kept: banner("weapon", "Kept weapon", "See the drops"),
	workshop_accepted: strip(
		"workshop",
		"Accepted in the workshop",
		"Take a look"
	),
};

/** A system post of a kind this list does not know yet. */
const NOTICE: AnnouncementStyle = strip("notice", "News", "Open");

/**
 * How to dress a feed post, or null for a player's own post. Every post with
 * a system headline is an announcement, also a kind added after this list.
 */
export function announcementStyle(post: {
	event: unknown;
	kind: string;
}): AnnouncementStyle | null {
	if (!post.event) {
		return null;
	}
	return STYLES[post.kind] ?? NOTICE;
}

export interface Progress {
	done: number;
	/** 0 to 100, whole. */
	percent: number;
	total: number;
}

export interface SubtitleParts {
	/** The sentence after the count ("Everyone ... rewarded."). */
	note: string;
	/** A count like 312/1,000 found in the text. */
	progress: Progress | null;
	/** The subtitle without the count and the note. */
	text: string;
}

/**
 * The kinds whose line has a count in it, written by the server. Every other
 * line can hold words of a player ("Part 1/2" or a dash in a forum title), so
 * nothing is taken out of those.
 */
const COUNTED: ReadonlySet<string> = new Set([
	"community_challenge_completed",
	"community_challenge_started",
]);
const COUNT = /\((\d[\d,]*)\/(\d[\d,]*)\)/;
const COMMA = /,/g;
const LEADING = /^[\s.]+/;

const toNumber = (text: string): number => Number(text.replace(COMMA, ""));

/**
 * Splits the line of a community goal, "Destroy 1,000 tanks (312/1,000)" or
 * "Destroy 1,000 tanks (1,000/1,000). Everyone ... rewarded.", into its name,
 * its count and its note. Any other line comes back as it is.
 */
export function splitSubtitle(kind: string, subtitle: string): SubtitleParts {
	const match = COUNTED.has(kind) ? COUNT.exec(subtitle) : null;
	const done = toNumber(match?.[1] ?? "");
	const total = toNumber(match?.[2] ?? "");
	if (!match || total <= 0) {
		return { note: "", progress: null, text: subtitle.trim() };
	}
	return {
		note: subtitle
			.slice(match.index + match[0].length)
			.replace(LEADING, "")
			.trim(),
		progress: {
			done,
			percent: Math.max(0, Math.min(100, Math.floor((done / total) * 100))),
			total,
		},
		text: subtitle.slice(0, match.index).trim(),
	};
}

const END_MARK = /[.!]+$/;

/** A headline without its closing full stop or exclamation marks. */
export const headline = (title: string): string =>
	title.trim().replace(END_MARK, "");

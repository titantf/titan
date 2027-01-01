// Lock-screen text of a push. Notification titles and messages may carry
// user-written text (comments, replies, staff notes), other users' names and
// money amounts; a push is shown on the lock screen and travels through
// Expo/APNs/FCM, so it never reuses them. Each type maps to a fixed,
// content-free template; the full text stays in the app's inbox.
// Browsers and the launcher (#1532) show the bell's own title and message
// (web push is encrypted end to end), without what somebody wrote unless the
// player turned that on: `deviceTextFor`.
import { PUSH_CATEGORIES, type PushCategory } from "@hype/contracts/push";

export interface PushText {
	body: string;
	title: string;
}

const OPEN = "Tap to see it in the app.";

/**
 * Types whose title and message are built only from staff/system data (event
 * titles, server hostnames, map, mission and item names) — sent as written.
 */
export const VERBATIM_PUSH_TYPES: ReadonlySet<string> = new Set([
	"event.starting_soon",
	"event.storm_soon",
	"server.seeding",
	"servers.interested",
	"wishlist.back",
	"wishlist.sale",
]);

/** Exact types first, then the longest matching `prefix.` entry. */
const TEMPLATES: Record<string, PushText> = {
	"achievement.tier": { body: OPEN, title: "You earned an achievement coin" },
	"ban-appeal.": { body: OPEN, title: "Update on your ban appeal" },
	"ban-appeal.reply": { body: OPEN, title: "New reply to your ban appeal" },
	"bingo.": { body: OPEN, title: "Your bingo draw ended" },
	"bingo.won": { body: OPEN, title: "You won at bingo" },
	"birthday.alert": { body: OPEN, title: "A friend has a birthday" },
	"birthday.gift_opened": { body: OPEN, title: "Your present was opened" },
	"blackjack.": { body: OPEN, title: "Your blackjack round ended" },
	"boost.start": { body: OPEN, title: "Your starting credits are here" },
	"boost.welcome": { body: OPEN, title: "You have an XP boost" },
	"casino.": { body: OPEN, title: "Arcade update" },
	"casino.giveaway.won": { body: OPEN, title: "You won a giveaway" },
	"casino.lottery.won": { body: OPEN, title: "You won the lottery" },
	"coinflip.": { body: OPEN, title: "Your coinflip finished" },
	"coinflip.returned": { body: OPEN, title: "Your coinflip was returned" },
	"contest.": { body: OPEN, title: "Update on your contest entry" },
	"contest.won": { body: OPEN, title: "You won an art contest" },
	"crash.": { body: OPEN, title: "Your crash round ended" },
	"event.": { body: OPEN, title: "Event update" },
	"forum.": { body: OPEN, title: "New forum activity" },
	"forum.award": { body: OPEN, title: "Your thread got an award" },
	"forum.category.thread": {
		body: OPEN,
		title: "New thread in a category you watch",
	},
	"forum.mention": { body: OPEN, title: "You were mentioned in the forum" },
	"forum.reply": { body: OPEN, title: "New reply in the forum" },
	"guild.giveaway": { body: OPEN, title: "New giveaway in your guild" },
	"hunt.card.leaves": { body: OPEN, title: "Play to keep your Hunt Card" },
	"hunt.card.left": { body: OPEN, title: "Your Hunt Card is back in play" },
	"items.": { body: OPEN, title: "You have a new item" },
	"jackpot.": { body: OPEN, title: "Jackpot finished" },
	"jackpot.refunded": { body: OPEN, title: "Your jackpot entry was returned" },
	"market.": { body: OPEN, title: "Market update" },
	"market.auction.cancelled": { body: OPEN, title: "An auction was cancelled" },
	"market.auction.outbid": { body: OPEN, title: "You were outbid" },
	"market.auction.sold": { body: OPEN, title: "Your auction sold" },
	"market.auction.unsold": { body: OPEN, title: "Your auction ended" },
	"market.auction.won": { body: OPEN, title: "You won an auction" },
	"market.listing.sold": { body: OPEN, title: "Your listing sold" },
	"market.mysterybox.paused": { body: OPEN, title: "Your bundle is paused" },
	"market.mysterybox.sold": { body: OPEN, title: "Your bundle sold" },
	"medal.earned": { body: OPEN, title: "You earned a medal" },
	"pets.eggReady": { body: OPEN, title: "Your egg is ready" },
	"poker.": { body: OPEN, title: "Update from your poker table" },
	"progression.weeklyReady": {
		body: OPEN,
		title: "Your weekly reward is ready",
	},
	"roulette.": { body: OPEN, title: "Your roulette round ended" },
	"social.": { body: OPEN, title: "New activity on your profile" },
	"social.award": { body: OPEN, title: "Your post got an award" },
	"social.friend_accept": {
		body: OPEN,
		title: "Your friend request was accepted",
	},
	"social.friend_request": { body: OPEN, title: "New friend request" },
	"social.group_invite": {
		body: OPEN,
		title: "You were invited to a group chat",
	},
	"social.group_mention": { body: OPEN, title: "You were mentioned in a chat" },
	"social.group_message": { body: OPEN, title: "New group message" },
	"social.mention": { body: OPEN, title: "You were mentioned" },
	"social.message": { body: OPEN, title: "New private message" },
	"social.post": { body: OPEN, title: "New post by a player you follow" },
	"support.": { body: OPEN, title: "Support update" },
	"support.invoice.": { body: OPEN, title: "Invoice update" },
	"support.ticket.closed": { body: OPEN, title: "Your ticket was closed" },
	"support.ticket.reply": { body: OPEN, title: "New reply to your ticket" },
	"support.topic.": { body: OPEN, title: "Your support topic changed" },
	"title.awarded": { body: OPEN, title: "You hold a title" },
	"title.granted": { body: OPEN, title: "You have a new title" },
	"tournament.": { body: OPEN, title: "Update on your tournament" },
	"trade.": { body: OPEN, title: "Trade update" },
	"trade.expired": { body: OPEN, title: "A trade offer expired" },
	"trade.received": { body: OPEN, title: "New trade offer" },
	"tradebot.": { body: OPEN, title: "Trade update" },
	"votebet.": { body: OPEN, title: "Your bet on a vote ended" },
};

const CATEGORY_TITLES: Record<PushCategory, string> = {
	activity: "New activity",
	casino: "Arcade update",
	forum: "New forum activity",
	items: "You have a new item",
	market: "Market update",
	store: "Store update",
	support: "Support update",
	system: "Account update",
	team: "Team update",
	trading: "Trade update",
};

const isCategory = (value: string): value is PushCategory =>
	(PUSH_CATEGORIES as readonly string[]).includes(value);

function template(type: string): PushText | null {
	const exact = TEMPLATES[type];
	if (exact) {
		return exact;
	}
	let best: string | null = null;
	for (const key of Object.keys(TEMPLATES)) {
		if (
			key.endsWith(".") &&
			type.startsWith(key) &&
			(best === null || key.length > best.length)
		) {
			best = key;
		}
	}
	return best ? (TEMPLATES[best] ?? null) : null;
}

/** Names of the groups, as the bell labels them (notification-categories.ts). */
export const GROUP_LABELS: Record<PushCategory, string> = {
	activity: "Activity",
	casino: "Arcade",
	forum: "Forum",
	items: "Items",
	market: "Market",
	store: "Store",
	support: "Support",
	system: "Titan",
	team: "Team",
	trading: "Trading",
};

const TITLE_MAX = 100;
const BODY_MAX = 240;
/** What somebody wrote closes a message as `: "their words"`. */
const QUOTED_END = /\s*:\s*"[\s\S]*"\s*$/u;

const clipTo = (text: string, max: number): string => {
	const chars = [...text.trim()];
	return chars.length > max
		? `${chars.slice(0, max - 1).join("")}…`
		: chars.join("");
};

/** The bell's text of a row for a browser or the launcher. */
export function deviceTextFor(
	row: { message?: string | null; title?: string | null },
	showPrivateText: boolean
): PushText {
	const message = row.message ?? "";
	return {
		body: clipTo(
			showPrivateText ? message : message.replace(QUOTED_END, "."),
			BODY_MAX
		),
		title: clipTo(row.title || "Titan.TF", TITLE_MAX),
	};
}

/** Title and body of the push for one notification row. */
export function pushTextFor(row: {
	category?: string | null;
	message?: string | null;
	title?: string | null;
	type: string;
}): PushText {
	if (VERBATIM_PUSH_TYPES.has(row.type)) {
		return { body: row.message ?? "", title: row.title || "titan.tf" };
	}
	const known = template(row.type);
	if (known) {
		return known;
	}
	const category =
		row.category && isCategory(row.category) ? row.category : "system";
	return { body: OPEN, title: CATEGORY_TITLES[category] };
}

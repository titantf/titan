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
 * titles, server hostnames, map names) — sent as written.
 */
export const VERBATIM_PUSH_TYPES: ReadonlySet<string> = new Set([
	"event.starting_soon",
	"server.seeding",
]);

/** Exact types first, then the longest matching `prefix.` entry. */
const TEMPLATES: Record<string, PushText> = {
	"casino.": { body: OPEN, title: "Casino update" },
	"casino.giveaway.won": { body: OPEN, title: "You won a giveaway" },
	"casino.lottery.won": { body: OPEN, title: "You won the lottery" },
	"coinflip.": { body: OPEN, title: "Your coinflip finished" },
	"event.": { body: OPEN, title: "Event update" },
	"forum.": { body: OPEN, title: "New forum activity" },
	"forum.mention": { body: OPEN, title: "You were mentioned in the forum" },
	"forum.reply": { body: OPEN, title: "New reply in the forum" },
	"items.": { body: OPEN, title: "You have a new item" },
	"jackpot.": { body: OPEN, title: "Jackpot finished" },
	"market.": { body: OPEN, title: "Market update" },
	"market.listing.sold": { body: OPEN, title: "Your listing sold" },
	"market.mysterybox.sold": { body: OPEN, title: "Your mystery box sold" },
	"social.": { body: OPEN, title: "New activity on your profile" },
	"social.mention": { body: OPEN, title: "You were mentioned" },
	"support.": { body: OPEN, title: "Support update" },
	"support.invoice.": { body: OPEN, title: "Invoice update" },
	"support.ticket.closed": { body: OPEN, title: "Your ticket was closed" },
	"support.ticket.reply": { body: OPEN, title: "New reply to your ticket" },
	"title.awarded": { body: OPEN, title: "You hold a title" },
	"title.granted": { body: OPEN, title: "You have a new title" },
	"trade.": { body: OPEN, title: "Trade update" },
	"trade.expired": { body: OPEN, title: "A trade offer expired" },
	"trade.received": { body: OPEN, title: "New trade offer" },
	"tradebot.": { body: OPEN, title: "Trade update" },
};

const CATEGORY_TITLES: Record<PushCategory, string> = {
	activity: "New activity",
	casino: "Casino update",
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

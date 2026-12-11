// Lock-screen text of a push. Notification titles and messages may carry
// user-written text (comments, replies, staff notes), other users' names and
// money amounts; a push is shown on the lock screen and travels through
// Expo/APNs/FCM, so it never reuses them. Each type maps to a fixed,
// content-free template; the full text stays in the app's inbox.
import type { PushCategory } from "@hype/contracts/push";
import { PUSH_CATEGORIES } from "@hype/contracts/push";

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

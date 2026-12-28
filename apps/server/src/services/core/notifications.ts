import type { NotificationActor } from "@hype/contracts/core";
import type { mongoose } from "@hype/db";
import {
	NOTIFICATION_CATEGORIES,
	type NotificationCategory,
	NotificationModel,
} from "@hype/db";

import type { ProfileCard } from "./user-cards";

type ActorCard = Pick<ProfileCard, "avatar" | "name" | "steamId">;
type ClientSession = mongoose.ClientSession;
type ObjectId = mongoose.Types.ObjectId;

/** Filters of the legacy notification centre: none (= Recent), a year, or a sender category. */
const YEAR_RE = /^\d{4}$/u;

export type NotificationFilter =
	| { kind: "recent" }
	| { kind: "year"; year: number }
	| { kind: "category"; category: NotificationCategory };

export function parseNotificationFilter(
	raw: string | undefined
): NotificationFilter {
	if (!raw || raw === "recent") {
		return { kind: "recent" };
	}
	if (YEAR_RE.test(raw)) {
		return { kind: "year", year: Number(raw) };
	}
	if ((NOTIFICATION_CATEGORIES as readonly string[]).includes(raw)) {
		return { category: raw as NotificationCategory, kind: "category" };
	}
	return { kind: "recent" };
}

/**
 * Mongo filter for a notification-centre view. Year filters select that
 * calendar year (UTC). Legacy used `date < <cutoff>` ("older than"), a bug.
 */
export function notificationFilterQuery(
	recipientId: string | ObjectId,
	filter: NotificationFilter
): Record<string, unknown> {
	const base: Record<string, unknown> = { recipientId };
	if (filter.kind === "year") {
		base.createdAt = {
			$gte: new Date(Date.UTC(filter.year, 0, 1)),
			$lt: new Date(Date.UTC(filter.year + 1, 0, 1)),
		};
	} else if (filter.kind === "category") {
		base.category = filter.category;
	}
	return base;
}

/** The notification page's combined view: category, year, unread and a text search, together. */
export interface NotificationView {
	category?: string;
	/** Legacy single `filter` (recent | year | category); `category`/`year` win over it. */
	filter?: string;
	q?: string;
	unread?: boolean;
	year?: number;
}

const escapeForRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");

/** Mongo filter for a combined view. Unknown categories are ignored, like `parseNotificationFilter`. */
export function notificationViewQuery(
	recipientId: string | ObjectId,
	view: NotificationView
): Record<string, unknown> {
	const legacy = parseNotificationFilter(view.filter);
	const known =
		view.category &&
		(NOTIFICATION_CATEGORIES as readonly string[]).includes(view.category)
			? view.category
			: undefined;
	const category =
		known ?? (legacy.kind === "category" ? legacy.category : undefined);
	const year = view.year ?? (legacy.kind === "year" ? legacy.year : undefined);
	const base = notificationFilterQuery(
		recipientId,
		year ? { kind: "year", year } : { kind: "recent" }
	);
	if (category) {
		base.category = category;
	}
	if (view.unread) {
		base.read = false;
	}
	const q = view.q?.trim();
	if (q) {
		const re = new RegExp(escapeForRegex(q.slice(0, 80)), "iu");
		base.$or = [{ title: re }, { message: re }];
	}
	return base;
}

interface LinkInput {
	message?: string | null;
	payload?: unknown;
	title?: string | null;
	type?: string | null;
}

const SAFE_PARAM = /^[\w#/-]{1,128}$/u;
/** A feed post, without the comment. */
const POST_PATH = /^\/activity\/[a-f0-9]{24}$/u;
const ROW_ID = /^[a-f0-9]{24}$/u;
const SAFE_PATH = /^\/(?!\/)[\w\-/.#?=&%]*$/u;

type LinkRule = [
	match: (title: string, message: string) => boolean,
	href: (p: string, viewerSteamId: string | null) => string | null,
];

const titleIs =
	(...titles: string[]) =>
	(title: string) =>
		titles.includes(title);
const titleHas = (part: string) => (title: string) => title.includes(part);
const withParam = (base: string, path: (p: string) => string) => (p: string) =>
	p ? path(p) : base;

/** Legacy notifications.php routing (first match wins), mapped onto the new routes. */
const LINK_RULES: LinkRule[] = [
	[
		titleIs("Support Reply", "Ticket Closed"),
		(p) => (p ? `/tickets/${p}` : null),
	],
	[
		// "Black Market" and "Marketplace" are the page's earlier names, in the
		// titles of notifications written then: old rows keep their link.
		titleIs(
			"New Item Acquired",
			"Item Sold on Black Market",
			"Item Sold on Marketplace",
			"Item Traded on Marketplace",
			"Item Sold on the Market",
			"Item Traded on the Market",
			"New Gift"
		),
		() => "/inventory",
	],
	[titleIs("Order Delivered", "Order Failed"), () => "/orders"],
	[
		(_, message) => message.includes("comment on your profile"),
		(_, viewer) => (viewer ? `/u/${viewer}` : "/profiles"),
	],
	[
		titleHas("Super Jackpot #"),
		withParam("/arcade/jackpot", (p) => `/arcade/jackpot/history#round-${p}`),
	],
	[
		titleHas("Lottery #"),
		withParam("/arcade/lottery", (p) => `/arcade/lottery/history?q=%23${p}`),
	],
	[
		titleHas("Coinflip #"),
		withParam("/arcade/coinflips", (p) => `/arcade/coinflips/${p}`),
	],
	[
		titleHas("Giveaway #"),
		withParam("/casino/giveaways", (p) => `/casino/giveaways/${p}`),
	],
	[titleHas("Trade Offer #"), () => "/trading"],
	// Help Center articles are docs pages now: the old address leads to the
	// right one (apps/web/src/lib/legacy-redirects-help.ts).
	[titleHas("Article "), withParam("/docs/help", (p) => `/help/article/${p}`)],
	[
		titleHas("Invoice #"),
		withParam("/servers/sponsored", (p) => `/servers/sponsored/invoices/${p}`),
	],
	[titleHas("Moderation Activity"), () => "/admin"],
];

/**
 * The player behind a notification, from a batch of profile cards keyed by
 * user id. No sender (system, bot): null. A sender with no profile left
 * (deleted account): an actor with no Steam id, shown without a link.
 */
export function notificationActor(
	senderId: unknown,
	cards: ReadonlyMap<string, ActorCard>
): NotificationActor | null {
	if (!senderId) {
		return null;
	}
	const card = cards.get(String(senderId));
	if (!card) {
		return { avatar: null, name: null, steamId: null };
	}
	return {
		avatar: card.avatar || null,
		name: card.name || null,
		steamId: card.steamId || null,
	};
}

/**
 * Deep link of a notification. New notifications set `payload.href`
 * (a same-site path). Legacy rows carry `payload.parameters` and are routed by
 * title exactly like notifications.php did.
 */
export function linkFor(
	n: LinkInput,
	viewerSteamId?: string | null
): string | null {
	const payload = (n.payload ?? {}) as {
		href?: unknown;
		parameters?: unknown;
		targetId?: unknown;
		tradeId?: unknown;
	};
	if (typeof payload.href === "string" && SAFE_PATH.test(payload.href)) {
		// Likes of a comment were stored with the post's address only (#1662).
		if (
			n.type === "social.comment_like" &&
			POST_PATH.test(payload.href) &&
			ROW_ID.test(String(payload.targetId))
		) {
			return `${payload.href}#comment-${payload.targetId}`;
		}
		return payload.href;
	}
	if (ROW_ID.test(String(payload.tradeId))) {
		// The offer itself: a new one waits for an answer, any other is history.
		const list = n.type === "trade.received" ? "/trading" : "/trading/history";
		return `${list}#trade-${payload.tradeId}`;
	}
	const title = n.title ?? "";
	const message = n.message ?? "";
	const raw =
		payload.parameters === null || payload.parameters === undefined
			? ""
			: String(payload.parameters);
	const p = SAFE_PARAM.test(raw) ? raw : "";
	const rule = LINK_RULES.find(([match]) => match(title, message));
	if (rule) {
		return rule[1](p, viewerSteamId ?? null);
	}
	if (!p) {
		return null;
	}
	return p.includes("thread/") ? `/forum/${p}` : `/activity/${p}`;
}

export interface NotifyInput {
	category?: NotificationCategory;
	/** Same-site path the notification links to. */
	href?: string;
	message: string;
	payload?: Record<string, unknown>;
	/** `false` keeps it in-app only (default: pushed to the user's devices, see services/push). */
	push?: boolean;
	recipientId: string | ObjectId;
	senderId?: string | ObjectId;
	title: string;
	/** Machine type, e.g. "referral.reward". */
	type: string;
}

/**
 * Create a notification (optionally inside a transaction). Every new
 * notification is also a push candidate: the `push-dispatch` job sends it to
 * the recipient's devices after commit, filtered by their preferences.
 */
export async function notify(
	input: NotifyInput,
	session?: ClientSession
): Promise<void> {
	await NotificationModel.create(
		[
			{
				category: input.category ?? "system",
				message: input.message,
				payload: {
					...input.payload,
					...(input.href ? { href: input.href } : {}),
				},
				...(input.push === false ? { push: false } : {}),
				recipientId: input.recipientId,
				senderId: input.senderId,
				title: input.title,
				type: input.type,
			},
		],
		{ session }
	);
}

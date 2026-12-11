// What the trading board's routers share: who is acting, the id parameters
// and the rate limits. The acting user is always read from the session (the
// user row for the id and role, the profile for the linked Steam account),
// never from anything a client sends.

import { searchParamsSchema } from "@hype/contracts/tf2-trading/query";
import { steamId64Schema } from "@hype/contracts/tf2-trading/steam";
import { z } from "zod";
import type { AppContext, RateLimitOptions } from "../../lib/http";
import { objectId, rateLimit } from "../../lib/http";
import type {
	SteamActor,
	TradingActor,
} from "../../services/tf2/trading/access";
import {
	requireSignedIn,
	requireSteamActor,
} from "../../services/tf2/trading/access";

/** The reader of a public route: the signed-in user, or null. */
export function viewerOf(c: AppContext): TradingActor | null {
	const user = c.get("user");
	if (!user) {
		return null;
	}
	const steamId = steamId64Schema.safeParse(c.get("profile")?.steamId);
	return {
		role: user.role ?? null,
		steamId: steamId.success ? steamId.data : null,
		userId: user.id,
	};
}

/** The signed-in user (401 otherwise). */
export const actorOf = (c: AppContext): TradingActor =>
	requireSignedIn(viewerOf(c));

/** The signed-in user with their linked Steam account (401, or 403 without one). */
export const steamActorOf = (c: AppContext): SteamActor =>
	requireSteamActor(viewerOf(c));

export const idParam = z.object({ id: objectId });

/** The query of a read that takes none: any key answers 400. */
export const noQuery = searchParamsSchema({});

const HOUR_MS = 3_600_000;
const MINUTE_MS = 60_000;

/**
 * The board's rate limits, one table so the suites can name a bucket. Every
 * route is limited per account: writes run requireUser first, so the subject
 * is the session user, and reads count the signed-in user or, signed out,
 * the address (IPv6 per /64). Reads are counted in this process only. The
 * catalog is typed into from the browser (a request per pause), so it has a
 * bucket of its own and does not spend the board's reads; so does the
 * status read the website asks before it shows the Outpost.
 */
export const TRADING_LIMITS = {
	/** Setting and clearing bookmarks. */
	bookmark: { key: "tf2.trading.bookmark", max: 60, windowMs: MINUTE_MS },
	/** Taking over a browser's bookmarks happens once after signing in. */
	bookmarkImport: {
		key: "tf2.trading.bookmark.import",
		max: 5,
		windowMs: HOUR_MS,
	},
	/** The item catalog: search, filter attributes and single items. */
	catalog: {
		key: "tf2.trading.catalog",
		max: 120,
		store: "memory",
		windowMs: MINUTE_MS,
	},
	/** New orders: a trader pricing a backpack posts many, still far under spam. */
	classifiedCreate: {
		key: "tf2.trading.classified.create",
		max: 40,
		windowMs: HOUR_MS,
	},
	comment: { key: "tf2.trading.comment", max: 10, windowMs: MINUTE_MS },
	/** New listings: the live cap (25) is reached in a few hours, not at once. */
	listingCreate: {
		key: "tf2.trading.listing.create",
		max: 10,
		windowMs: HOUR_MS,
	},
	/** A moderator's decisions: a queue worked through quickly, never a script. */
	moderation: { key: "tf2.trading.moderation", max: 60, windowMs: MINUTE_MS },
	/**
	 * Every read of the board: the public lists, order books, posts, threads
	 * and trader pages, the caller's own rows and the staff queue.
	 */
	read: {
		key: "tf2.trading.read",
		max: 240,
		store: "memory",
		windowMs: MINUTE_MS,
	},
	report: { key: "tf2.trading.report", max: 10, windowMs: HOUR_MS },
	/** Whether the board is switched on (answers while it is held off too). */
	status: {
		key: "tf2.trading.status",
		max: 120,
		store: "memory",
		windowMs: MINUTE_MS,
	},
	/** Edits, bumps, closing and deleting one's own posts and comments. */
	write: { key: "tf2.trading.write", max: 30, windowMs: MINUTE_MS },
} as const satisfies Record<string, RateLimitOptions>;

export type TradingLimit = keyof typeof TRADING_LIMITS;

export const bookmarkLimit = rateLimit(TRADING_LIMITS.bookmark);
export const bookmarkImportLimit = rateLimit(TRADING_LIMITS.bookmarkImport);
export const catalogLimit = rateLimit(TRADING_LIMITS.catalog);
export const classifiedCreateLimit = rateLimit(TRADING_LIMITS.classifiedCreate);
export const commentLimit = rateLimit(TRADING_LIMITS.comment);
export const listingCreateLimit = rateLimit(TRADING_LIMITS.listingCreate);
export const moderationLimit = rateLimit(TRADING_LIMITS.moderation);
export const readLimit = rateLimit(TRADING_LIMITS.read);
export const reportLimit = rateLimit(TRADING_LIMITS.report);
export const statusLimit = rateLimit(TRADING_LIMITS.status);
export const writeLimit = rateLimit(TRADING_LIMITS.write);

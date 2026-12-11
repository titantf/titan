// Shared helpers for the workshop package (votes + workshop submissions).

import { hasRole } from "@hype/auth";
import { DomainError } from "@hype/contracts/errors";
import { mongoose, NotificationModel } from "@hype/db";
import { ENV } from "../../env.server";
import { absoluteSiteUrl } from "../../lib/site";
import { postJsonWebhook } from "../../lib/webhook";
import { SearchBusy, withSearchSlot } from "../core/text-search";
import { loadUserCards } from "../core/user-cards";

export type ObjectId = mongoose.Types.ObjectId;
export type ClientSession = mongoose.ClientSession;

export interface AuthorView {
	avatar: string;
	id: string;
	level: number;
	name: string;
	nameColor: string;
	steamId: string | null;
}

const UNKNOWN_AUTHOR = (id: string): AuthorView => ({
	avatar: "",
	id,
	level: 1,
	name: "Unknown",
	nameColor: "",
	steamId: null,
});

/** Display info (name, avatar, level…) for a set of user ids, keyed by user id string. */
export async function loadAuthors(
	userIds: Iterable<ObjectId | string>
): Promise<Map<string, AuthorView>> {
	const ids = [...new Set([...userIds].map(String))];
	const cards = await loadUserCards(ids);
	const map = new Map<string, AuthorView>();
	for (const id of ids) {
		const card = cards.get(id);
		map.set(
			id,
			card?.hasProfile
				? {
						avatar: card.avatar,
						id,
						level: card.level,
						name: card.name,
						nameColor: card.nameColor,
						steamId: card.steamId || null,
					}
				: UNKNOWN_AUTHOR(id)
		);
	}
	return map;
}

export const authorOf = (map: Map<string, AuthorView>, id: unknown) =>
	map.get(String(id)) ?? UNKNOWN_AUTHOR(String(id));

/** Moderators and above (legacy `$mod || $admin`). */
export const isModerator = (role: string | null | undefined): boolean =>
	hasRole(role, "mod");

/** The single "master" account in legacy (`$master`) → root role. */
export const isMaster = (role: string | null | undefined): boolean =>
	hasRole(role, "root");

export const toObjectId = (id: string | ObjectId): ObjectId =>
	typeof id === "string" ? new mongoose.Types.ObjectId(id) : id;

/**
 * `deleted` filter for lists. Always an `$in` of point values (legacy rows may
 * lack the field → null), so the `{deleted, <sort>, _id}` indexes merge each
 * value's range in sort order instead of sorting every row in memory.
 */
export const deletedFilter = (staff: boolean) => ({
	deleted: { $in: staff ? [false, true, null] : [false, null] },
});

const MAX_TIME_MS_EXPIRED = 50;

/**
 * Run a public `$text` search under the shared search slot; a query that
 * hits `maxTimeMS(SEARCH_MAX_TIME_MS)` answers 503 SEARCH_BUSY, not 500.
 */
export async function inSearchSlot<T>(fn: () => Promise<T>): Promise<T> {
	try {
		return await withSearchSlot(fn);
	} catch (error) {
		if ((error as { code?: number }).code === MAX_TIME_MS_EXPIRED) {
			const busy = new SearchBusy({ cause: error });
			throw busy;
		}
		throw error;
	}
}

/** Normalise a tag list: trimmed, non-empty, unique, max 20 × 32 chars. */
export function normalizeTags(tags: readonly string[]): string[] {
	const out: string[] = [];
	for (const raw of tags) {
		const tag = raw.trim().slice(0, 32);
		if (tag && !out.includes(tag)) {
			out.push(tag);
		}
		if (out.length >= 20) {
			break;
		}
	}
	return out;
}

/** System notification from "Titan.TF Support" (legacy sender_id 'BOT'). */
export async function notifyUser(
	recipientId: ObjectId | string,
	notification: {
		message: string;
		payload: Record<string, unknown>;
		title: string;
		type: string;
	},
	session?: ClientSession | null
): Promise<void> {
	await NotificationModel.create(
		[
			{
				category: "support",
				message: notification.message,
				payload: notification.payload,
				recipientId: toObjectId(recipientId),
				title: notification.title,
				type: notification.type,
			},
		],
		{ session: session ?? undefined }
	);
}

/**
 * Best-effort Discord webhook (legacy hard-coded URL; now read from
 * WORKSHOP_DISCORD_WEBHOOK_URL and skipped when unset). Never throws.
 */
export async function postDiscord(content: string): Promise<void> {
	const url = ENV.WORKSHOP_DISCORD_WEBHOOK_URL;
	if (!url) {
		return;
	}
	// Never throws: notifications must not break the request.
	await postJsonWebhook(
		"workshop.discord",
		url,
		{ content },
		{ timeoutMs: 5000 }
	);
}

/** Public site origin for links in notifications / webhooks. */
export const siteUrl = (path: string): string => absoluteSiteUrl(path);

/** Mongo duplicate-key error (E11000). */
export { isDuplicateKeyError as isDuplicateKey } from "@hype/db/lib/errors";

/** Domain error thrown by workshop services; rendered by the workshop router. */
export class WorkshopError extends DomainError {
	declare readonly status: 400 | 401 | 403 | 404 | 409 | 422;
	constructor(
		status: WorkshopError["status"],
		code: string,
		message: string,
		options?: { cause?: unknown }
	) {
		super(status, code, message, undefined, options);
		this.name = "WorkshopError";
	}
}

export const notFoundError = (what: string) =>
	new WorkshopError(404, "NOT_FOUND", `${what} not found`);
export const duplicateError = (message: string, cause: unknown) =>
	new WorkshopError(409, "DUPLICATE", message, { cause });
export const forbiddenError = (message = "Forbidden") =>
	new WorkshopError(403, "FORBIDDEN", message);

/** The acting user as seen by services (decoupled from Hono / Better Auth). */
export interface Actor {
	id: string;
	role: string;
	steamId: string | null;
}

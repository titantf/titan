// Rules and row parts shared by the staff content managers: activity posts
// and comments (services/social/staff-*) and the forum (services/forum/staff-*).
import type { Role } from "@hype/auth";
import { hasRole, outranks } from "@hype/auth";
import { DomainError } from "@hype/contracts/errors";
import type {
	StaffContentAuthor,
	StaffContentState,
	StaffPersonRef,
	StaffRemovalFields,
	StaffRowActions,
} from "@hype/contracts/staff-content";
import { mongoose, UserModel } from "@hype/db";
import { escapeRegex, isObjectIdString } from "@hype/db/lib/text";

import type { StaffActor } from "../admin/logs";
import type { UserCard } from "../core/user-cards";
import { loadUserCards } from "../core/user-cards";
import { resolveProfile } from "../social/profiles";

type ObjectIdT = mongoose.Types.ObjectId;
type IdLike = string | ObjectIdT | null | undefined;

/** The acting staff member: who they are (staff log) and their role. */
export type StaffModerator = StaffActor & { role: Role };

/** Domain error of the staff content routes (`{ error: { code, message } }`). */
export class StaffContentError extends DomainError {
	declare readonly status: 400 | 403 | 404 | 409;
	constructor(
		status: StaffContentError["status"],
		code: string,
		message: string
	) {
		super(status, code, message);
		this.name = "StaffContentError";
	}
}

/** `deleted` values of posts, comments, threads and replies. */
export const REMOVAL = { author: 1, staff: 2, visible: 0 } as const;

export function stateOf(deleted: number | null | undefined): StaffContentState {
	if (deleted === REMOVAL.staff) {
		return "removedByStaff";
	}
	return deleted === REMOVAL.author ? "removedByAuthor" : "visible";
}

export type StateFilter = "visible" | "removed" | "all";

/**
 * Mongo filter for a state chip. `all` lists the three values instead of
 * leaving the field out, so the `{ deleted, createdAt }` indexes still serve
 * the sorted list.
 */
export function deletedFilter(state: StateFilter): Record<string, unknown> {
	if (state === "visible") {
		return { deleted: REMOVAL.visible };
	}
	return {
		deleted: {
			$in:
				state === "removed"
					? [REMOVAL.author, REMOVAL.staff]
					: [REMOVAL.visible, REMOVAL.author, REMOVAL.staff],
		},
	};
}

/* --------------------------------- roles ---------------------------------- */

/** Stored role of a content author ("user" when the account is gone). */
export async function authorRole(authorId: IdLike): Promise<string | null> {
	if (!authorId) {
		return null;
	}
	const user = await UserModel.findById(authorId)
		.select("role")
		.lean<{ role?: string | null }>();
	return user?.role ?? null;
}

/**
 * Same rule as `assertCanModerate` (routes/admin/shared.ts), for content:
 * staff act on content of authors strictly below their own role (root on
 * anyone's), and never on their own content here (`ownMessage` says where to
 * go instead). Content without an author (system posts) passes.
 */
export function assertCanModerateAuthor(
	actor: StaffModerator,
	author: ContentAuthor | null,
	ownMessage: string
): void {
	const block = moderationBlock(actor, author);
	if (block === "self") {
		throw new StaffContentError(400, "CANNOT_MODIFY_SELF", ownMessage);
	}
	if (block === "role") {
		throw new StaffContentError(
			403,
			"FORBIDDEN",
			"The author has an equal or higher role"
		);
	}
}

export interface ContentAuthor {
	id: string;
	role: string | null | undefined;
}

/** Why `actor` may not act on content of `author` (null = they may). */
export function moderationBlock(
	actor: StaffModerator,
	author: ContentAuthor | null
): "self" | "role" | null {
	if (!author) {
		return null;
	}
	if (author.id === String(actor.id)) {
		return "self";
	}
	return actor.role !== "root" && hasRole(author.role, actor.role)
		? "role"
		: null;
}

/**
 * Restoring undoes another staff member's removal: allowed for removals made
 * by staff of the same or a lower role (root restores anything).
 */
export const canUndoRemoval = (
	actor: StaffModerator,
	removerRole: string | null | undefined
): boolean => actor.role === "root" || !outranks(removerRole, actor.role);

export function assertCanUndoRemoval(
	actor: StaffModerator,
	removerRole: string | null
): void {
	if (!canUndoRemoval(actor, removerRole)) {
		throw new StaffContentError(
			403,
			"FORBIDDEN",
			"This was removed by staff with a higher role"
		);
	}
}

/** Guards shared by every restore: only staff removals come back. */
export function assertRestorable(deleted: number | null | undefined): void {
	if (deleted === REMOVAL.author) {
		throw new StaffContentError(
			409,
			"REMOVED_BY_AUTHOR",
			"The author deleted this. Staff cannot restore it."
		);
	}
	if (deleted !== REMOVAL.staff) {
		throw new StaffContentError(409, "NOT_REMOVED", "This is not removed.");
	}
}

export const alreadyRemoved = () =>
	new StaffContentError(409, "ALREADY_REMOVED", "This is already removed.");

/* --------------------------------- people --------------------------------- */

export type People = Map<string, UserCard>;

/** One batched lookup for every author, remover and target on a page. */
export const loadPeople = (ids: Iterable<IdLike>): Promise<People> =>
	loadUserCards(ids);

export function toAuthor(people: People, id: IdLike): StaffContentAuthor {
	const key = String(id);
	const card = people.get(key);
	return {
		avatar: card?.avatar ?? "",
		id: key,
		name: card?.name ?? "Unknown",
		role: card?.role ?? "user",
		steamId: card?.steamId ?? "",
	};
}

export const toPerson = (people: People, id: IdLike): StaffPersonRef | null =>
	id
		? { id: String(id), name: people.get(String(id))?.name ?? "Unknown" }
		: null;

export interface RemovalSource {
	authorId?: IdLike;
	deleted?: number | null;
	deletedAt?: Date | null;
	deletedById?: IdLike;
	deletedReason?: string | null;
}

/**
 * Who removed it, when and why. Rows deleted by their author before the
 * remover was recorded name the author.
 */
export function removalFields(
	doc: RemovalSource,
	people: People,
	actor: StaffModerator
): StaffRemovalFields {
	const state = stateOf(doc.deleted);
	const can = rowActions(actor, doc, people);
	if (state === "visible") {
		return {
			can,
			removalReason: null,
			removedAt: null,
			removedBy: null,
			state,
		};
	}
	const byId =
		doc.deletedById ?? (state === "removedByAuthor" ? doc.authorId : null);
	return {
		can,
		removalReason: doc.deletedReason || null,
		removedAt: doc.deletedAt ? new Date(doc.deletedAt).toISOString() : null,
		removedBy: toPerson(people, byId),
		state,
	};
}

/**
 * What the viewer may do with a row, by the same rules the actions enforce,
 * so the console shows no control that would be refused.
 */
export function rowActions(
	actor: StaffModerator,
	doc: RemovalSource,
	people: People
): StaffRowActions {
	const author = doc.authorId
		? {
				id: String(doc.authorId),
				role: people.get(String(doc.authorId))?.role,
			}
		: null;
	const mayAct = moderationBlock(actor, author) === null;
	const state = stateOf(doc.deleted);
	const remover = doc.deletedById
		? people.get(String(doc.deletedById))?.role
		: null;
	return {
		remove: state === "visible" && mayAct,
		restore:
			state === "removedByStaff" && mayAct && canUndoRemoval(actor, remover),
	};
}

/* -------------------------------- filters --------------------------------- */

export interface AuthorFilter {
	id: ObjectIdT;
	person: StaffPersonRef;
}

/**
 * `author=`: a user id or a SteamID in any format (also a profile handle) →
 * the user's ObjectId and name; null when nobody matches (the list is then
 * empty).
 */
export async function resolveAuthorFilter(
	key: string
): Promise<AuthorFilter | null> {
	const ref = await resolveProfile(key);
	let userId: string | null = null;
	if (ref) {
		userId = String(ref.userId);
	} else if (isObjectIdString(key)) {
		userId = key;
	}
	if (!userId) {
		return null;
	}
	// A deleted account has no card; its content can still be listed by id.
	const card = (await loadUserCards([userId])).get(userId);
	return {
		id: new mongoose.Types.ObjectId(userId),
		person: { id: userId, name: card?.name ?? "Unknown" },
	};
}

/** Text search without an index reads at most this many days back. */
export const SEARCH_WINDOW_DAYS = 90;
/** Upper bound for one staff list query (search or count). */
export const STAFF_QUERY_MAX_MS = 5000;

const DAY_MS = 86_400_000;

export interface CreatedBounds {
	$gte?: Date;
	$lt?: Date;
}

/**
 * `createdAt` bounds of a From / To filter. Both are UTC dates (YYYY-MM-DD)
 * and both days are included.
 */
export function createdBounds(from?: string, to?: string): CreatedBounds {
	const bounds: CreatedBounds = {};
	if (from) {
		bounds.$gte = new Date(`${from}T00:00:00.000Z`);
	}
	if (to) {
		bounds.$lt = new Date(Date.parse(`${to}T00:00:00.000Z`) + DAY_MS);
	}
	if (bounds.$gte && bounds.$lt && bounds.$gte >= bounds.$lt) {
		throw new StaffContentError(
			400,
			"INVALID_RANGE",
			"The From date is after the To date."
		);
	}
	return bounds;
}

/**
 * Case-insensitive substring match on `message` for collections without a
 * text index (comments, wall comments, forum replies), together with the
 * date filter. The term is escaped, so it is always a literal. Bounded: with
 * an author or parent filter the index on that field limits the scan;
 * without one only the last SEARCH_WINDOW_DAYS days are read (a From date
 * inside that window narrows it further, an older one does not widen it).
 */
export function messageSearch(
	q: string | undefined,
	bounded: boolean,
	bounds: CreatedBounds = {},
	now = Date.now()
): { filter: Record<string, unknown>; windowDays: number | null } {
	const term = q?.trim();
	const created: CreatedBounds = { ...bounds };
	const filter: Record<string, unknown> = {};
	let windowDays: number | null = null;
	if (term) {
		filter.message = { $options: "i", $regex: escapeRegex(term) };
		if (!bounded) {
			const start = new Date(now - SEARCH_WINDOW_DAYS * DAY_MS);
			if (!created.$gte || created.$gte < start) {
				created.$gte = start;
			}
			windowDays = SEARCH_WINDOW_DAYS;
		}
	}
	if (created.$gte || created.$lt) {
		filter.createdAt = created;
	}
	return { filter, windowDays };
}

/** 400 for an order that does not apply to the list asked for. */
export const invalidSort = () =>
	new StaffContentError(
		400,
		"INVALID_SORT",
		"This order does not apply to this list."
	);

export const iso = (date: Date | string | null | undefined): string | null =>
	date ? new Date(date).toISOString() : null;

// Event types, errors, permissions and loaders shared by every events module.
import { hasRole, outranks } from "@hype/auth/lib/roles";
import { DomainError } from "@hype/contracts/errors";
import type { EventRepeatInterval } from "@hype/db";
import { EventModel, mongoose, UserModel } from "@hype/db";
import { loadProfileCards } from "../core/user-cards";
import type { ObjectIdT, Session } from "./types";

/* --------------------------------- types ---------------------------------- */

export interface Actor {
	/** Display name, for the staff log (routes set it; tests may leave it out). */
	name?: string | null;
	role: string | null | undefined;
	steamId?: string | null;
	userId: string;
}

const EVENT_ERROR_STATUS = {
	FORBIDDEN: 403,
	INVALID_STATE: 409,
	NOT_FOUND: 404,
	REASON_REQUIRED: 400,
	REGISTRATION_CLOSED: 409,
} as const;

export class EventError extends DomainError {
	declare readonly code: keyof typeof EVENT_ERROR_STATUS;
	constructor(code: EventError["code"], message?: string) {
		super(EVENT_ERROR_STATUS[code], code, message ?? code);
		this.name = "EventError";
	}
}

export interface EventLean {
	_id: ObjectIdT;
	banner: string;
	canRegister: boolean;
	challengeSetId?: ObjectIdT | null;
	createdAt: Date;
	deleted: boolean;
	description: string;
	endAt?: Date | null;
	hostId?: ObjectIdT | null;
	hostSteamId?: string | null;
	legacyId?: number | string | null;
	link: string;
	parentId?: ObjectIdT | null;
	pending: boolean;
	remarks: string;
	repeatEnd?: Date | null;
	repeatInterval: EventRepeatInterval;
	reviewedAt?: Date | null;
	reviewedBy?: ObjectIdT | null;
	rsvpCounts: { yes: number; maybe: number; no: number };
	serverIp: string;
	startAt: Date;
	tags: string[];
	title: string;
	updatedAt: Date;
	views: number;
}

/* ------------------------------ permissions ------------------------------- */
// Legacy roles: "master" (owner account) ≈ admin+, "mod || admin" ≈ mod+.

/** Staff can approve/reject/restore events, link challenges and add bonuses. */
export const isStaff = (actor: Actor | null) =>
	!!actor && hasRole(actor.role, "mod");
/** Admins can create system-hosted and recurring events and edit any event. */
export const isAdmin = (actor: Actor | null) =>
	!!actor && hasRole(actor.role, "admin");

export const isHost = (actor: Actor | null, event: Pick<EventLean, "hostId">) =>
	!!actor && !!event.hostId && String(event.hostId) === actor.userId;

export const canEdit = (
	actor: Actor | null,
	event: Pick<EventLean, "hostId">
) => isHost(actor, event) || isAdmin(actor);

/**
 * Staff remove someone else's event only when they outrank its host (root:
 * anyone). Events hosted by Titan (no host) are open to every staff member.
 */
export const canRemoveAsStaff = (
	actor: Actor | null,
	host: { role?: string | null } | null
) =>
	isStaff(actor) &&
	(!host || hasRole(actor?.role, "root") || outranks(actor?.role, host.role));

/** Roles of the given hosts, by user id (for `canRemoveAsStaff`). */
export async function hostRoles(
	hostIds: (ObjectIdT | string | null | undefined)[],
	session?: Session
): Promise<Map<string, string | null>> {
	const ids = [...new Set(hostIds.filter(Boolean).map(String))].filter((id) =>
		mongoose.isValidObjectId(id)
	);
	if (ids.length === 0) {
		return new Map();
	}
	const users = await UserModel.find({ _id: { $in: ids } }, { role: 1 })
		.session(session ?? null)
		.lean<{ _id: ObjectIdT; role?: string | null }[]>();
	return new Map(users.map((u) => [String(u._id), u.role ?? null]));
}

/** Who may open an event page. Deleted → staff; pending → host or staff. */
export function canView(
	actor: Actor | null,
	event: Pick<EventLean, "deleted" | "pending" | "hostId">
) {
	if (event.deleted) {
		return isStaff(actor) || isHost(actor, event);
	}
	if (event.pending) {
		return isStaff(actor) || isHost(actor, event);
	}
	return true;
}

/** Public visibility filter (legacy `deleted = 0 AND pending = 0`). */
export const VISIBLE = { deleted: false, pending: false } as const;

/* -------------------------------- helpers --------------------------------- */

export function loadEvent(id: string): Promise<EventLean | null> {
	if (!mongoose.isValidObjectId(id)) {
		return Promise.resolve(null);
	}
	return EventModel.findById(id).lean<EventLean>();
}

export async function mustLoad(id: string, session?: Session) {
	if (!mongoose.isValidObjectId(id)) {
		throw new EventError("NOT_FOUND", "Event not found");
	}
	const event = await EventModel.findById(id)
		.session(session ?? null)
		.lean<EventLean>();
	if (!event) {
		throw new EventError("NOT_FOUND", "Event not found");
	}
	return event;
}

/* -------------------------------- profiles -------------------------------- */

export interface PublicProfile {
	avatar: string;
	name: string;
	nameColor: string;
	steamId: string;
	userId: string;
}

export async function profilesFor(
	userIds: (ObjectIdT | string | null | undefined)[]
): Promise<Map<string, PublicProfile>> {
	const cards = await loadProfileCards(userIds);
	return new Map(
		[...cards].map(([id, p]) => [
			id,
			{
				avatar: p.avatar,
				name: p.name,
				nameColor: p.nameColor,
				steamId: p.steamId,
				userId: id,
			},
		])
	);
}

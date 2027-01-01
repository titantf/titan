// Event types, errors, permissions and loaders shared by every events module.
import { hasRole, outranks } from "@hype/auth/lib/roles";
import { DomainError } from "@hype/contracts/errors";
import type { PublicProfile } from "@hype/contracts/events";
import {
	EventModel,
	type EventRepeatInterval,
	mongoose,
	UserModel,
} from "@hype/db";
import { loadUserCards } from "../core/user-cards";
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
	INVALID_CAMPAIGN: 400,
	INVALID_LINK: 400,
	INVALID_STATE: 409,
	NOT_FOUND: 404,
	PRICE_CHANGED: 409,
	REASON_REQUIRED: 400,
	REGISTRATION_CLOSED: 409,
	UNAVAILABLE: 503,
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
	/** Players who host it too (#1148); unset on events from before. */
	coHostIds?: ObjectIdT[] | null;
	/** Workshop contracts (#1148); unset on events from before. */
	contractIds?: ObjectIdT[] | null;
	createdAt: Date;
	deleted: boolean;
	description: string;
	endAt?: Date | null;
	/** Gems paid to create it (#396), who paid and when they went back. */
	feeGems?: number | null;
	feePaidBy?: ObjectIdT | null;
	feeRefundedAt?: Date | null;
	/** For the members of this guild alone (#6338, ./guild-viewer). */
	guildId?: ObjectIdT | null;
	guildOnly?: boolean | null;
	hostId?: ObjectIdT | null;
	hostSteamId?: string | null;
	legacyId?: number | string | null;
	link: string;
	parentId?: ObjectIdT | null;
	pending: boolean;
	remarks: string;
	/** When it was removed; dates that went together have the same time. */
	removedAt?: Date | null;
	repeatEnd?: Date | null;
	repeatInterval: EventRepeatInterval;
	reviewedAt?: Date | null;
	reviewedBy?: ObjectIdT | null;
	rsvpCounts: { yes: number; maybe: number; no: number };
	serverIp: string;
	startAt: Date;
	tags: string[];
	/** The zone a series repeats in; unset on events from before (#4508). */
	timeZone?: string | null;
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

/** Root may give any reward item, as in the Challenge Factory. */
export const isRootActor = (actor: Actor | null) =>
	!!actor && hasRole(actor.role, "root");

/** The main host. Only they (and staff) delete the event or hand it over. */
export const isHost = (actor: Actor | null, event: Pick<EventLean, "hostId">) =>
	!!actor && !!event.hostId && String(event.hostId) === actor.userId;

/** One of the co-hosts. They see the event while it is pending and edit it. */
export const isCoHost = (
	actor: Actor | null,
	event: Pick<EventLean, "coHostIds">
) =>
	!!actor && (event.coHostIds ?? []).some((id) => String(id) === actor.userId);

/** A deleted or rejected event is closed to its co-hosts. */
export const canEdit = (
	actor: Actor | null,
	event: Pick<EventLean, "coHostIds" | "deleted" | "hostId">
) =>
	isHost(actor, event) ||
	isAdmin(actor) ||
	(!event.deleted && isCoHost(actor, event));

/** "My events": series roots the player hosts, or co-hosts and not deleted. */
export const mineFilter = (userId: string): Record<string, unknown> => ({
	$or: [
		{ hostId: userId, parentId: null },
		{ coHostIds: userId, deleted: false, parentId: null },
	],
});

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

/** Who may open an event page. Deleted → main host or staff; pending → co-hosts too. */
export function canView(
	actor: Actor | null,
	event: Pick<EventLean, "coHostIds" | "deleted" | "pending" | "hostId">
) {
	if (event.deleted) {
		return isStaff(actor) || isHost(actor, event);
	}
	if (event.pending) {
		return isStaff(actor) || isHost(actor, event) || isCoHost(actor, event);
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

export type { PublicProfile } from "@hype/contracts/events";

/**
 * Hosts and comment authors by user id: name, picture, colour, and what
 * profiles and chat show beside the name (name tags first, then the level).
 */
export async function profilesFor(
	userIds: (ObjectIdT | string | null | undefined)[]
): Promise<Map<string, PublicProfile>> {
	const cards = await loadUserCards(userIds);
	return new Map(
		[...cards].map(([id, card]) => [
			id,
			{
				avatar: card.avatar,
				birthday: card.birthday,
				flair: card.flair,
				level: card.level,
				name: card.name,
				nameColor: card.nameColor,
				rebirths: card.rebirths,
				steamId: card.steamId,
				tags: card.tags,
				userId: id,
			},
		])
	);
}

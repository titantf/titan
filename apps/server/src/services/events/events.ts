// Event writes: create / edit (recurring series). Pure DB code (no Hono), so
// it is unit-testable. Moderation lives in ./moderation, RSVPs in ./rsvp,
// comments and views in ./engagement, types and permissions in ./access.
import type { EventRepeatInterval } from "@hype/db";
import {
	EventBoostModel,
	EventCommentModel,
	EventModel,
	EventRegistrationModel,
	mongoose,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import type { Actor, EventLean } from "./access";
import { canEdit, EventError, isAdmin, isStaff, mustLoad } from "./access";
import { generateOccurrences } from "./schedule";
import type { ObjectIdT, Session } from "./types";
import type { BoostInput, EventInput } from "./validation";

const { ObjectId } = mongoose.Types;

const normalizeTags = (tags: string[]) => [
	...new Set(tags.map((t) => t.trim()).filter(Boolean)),
];

function sanitizeBoosts(boosts: BoostInput[]) {
	return boosts.map((b) => ({
		icon: b.icon,
		iconBg: b.iconBg,
		text: b.text,
	}));
}

/* --------------------------------- create --------------------------------- */

export interface CreateResult {
	childCount: number;
	event: EventLean;
}

/**
 * Create an event (+ generated recurring children + bonuses) atomically.
 * Players' events start pending (moderator review); staff events are public.
 */
export async function createEvent(
	actor: Actor,
	input: EventInput
): Promise<CreateResult> {
	const staff = isStaff(actor);
	const admin = isAdmin(actor);
	const system = input.system && admin;
	const repeatInterval: EventRepeatInterval = admin
		? input.repeatInterval
		: "none";
	const repeatEnd = repeatInterval === "none" ? null : input.repeatEnd;

	const base = {
		banner: input.banner,
		canRegister: input.canRegister,
		challengeSetId:
			staff && input.challengeSetId ? new ObjectId(input.challengeSetId) : null,
		description: input.description,
		hostId: system ? null : new ObjectId(actor.userId),
		hostSteamId: system ? null : (actor.steamId ?? null),
		link: input.link,
		pending: !staff,
		repeatEnd,
		repeatInterval,
		serverIp: input.serverIp,
		tags: normalizeTags(input.tags),
		title: input.title,
	};

	return await withTransaction(async (session) => {
		const [root] = await EventModel.create(
			[{ ...base, endAt: input.endAt, startAt: input.startAt }],
			{ session }
		);
		if (!root) {
			throw new Error("Event insert failed");
		}
		const occurrences = generateOccurrences(
			{ endAt: input.endAt, startAt: input.startAt },
			repeatInterval,
			repeatEnd
		);
		if (occurrences.length > 0) {
			// Children inherit `pending` (legacy let them bypass moderation).
			await EventModel.insertMany(
				occurrences.map((o) => ({ ...base, ...o, parentId: root._id })),
				{ session }
			);
		}
		// Bonuses are staff-only (legacy let anyone advertise fake "10X XP").
		if (staff && input.boosts.length > 0) {
			await EventBoostModel.insertMany(
				sanitizeBoosts(input.boosts).map((b) => ({ ...b, eventId: root._id })),
				{ session }
			);
		}
		return {
			childCount: occurrences.length,
			event: root.toObject() as unknown as EventLean,
		};
	});
}

/* ---------------------------------- edit ---------------------------------- */

const sameTime = (a?: Date | null, b?: Date | null) =>
	(a?.getTime() ?? null) === (b?.getTime() ?? null);

async function purgeChildren(rootId: ObjectIdT, session: Session) {
	const children = await EventModel.find({ parentId: rootId }, { _id: 1 })
		.session(session)
		.lean();
	const ids = children.map((c) => c._id);
	if (ids.length === 0) {
		return 0;
	}
	await EventRegistrationModel.deleteMany(
		{ eventId: { $in: ids } },
		{ session }
	);
	await EventCommentModel.deleteMany({ eventId: { $in: ids } }, { session });
	await EventModel.deleteMany({ _id: { $in: ids } }, { session });
	return ids.length;
}

/**
 * Fields only privileged editors may change; others keep the stored values
 * (legacy wiped challenge / recurrence on non-staff edits and moved the host
 * to whoever edited).
 */
function privilegedFields(actor: Actor, root: EventLean, input: EventInput) {
	const admin = isAdmin(actor);
	let challengeSetId = root.challengeSetId ?? null;
	if (isStaff(actor)) {
		challengeSetId = input.challengeSetId
			? new ObjectId(input.challengeSetId)
			: null;
	}
	let { repeatInterval } = root;
	let repeatEnd = root.repeatEnd ?? null;
	let hostId = root.hostId ?? null;
	let hostSteamId = root.hostSteamId ?? null;
	if (admin) {
		({ repeatInterval } = input);
		repeatEnd = repeatInterval === "none" ? null : input.repeatEnd;
		if (input.system) {
			hostId = null;
			hostSteamId = null;
		} else if (!hostId) {
			// Turning "system" off makes the editing admin the host.
			hostId = new ObjectId(actor.userId);
			hostSteamId = actor.steamId ?? null;
		}
	}
	return { challengeSetId, hostId, hostSteamId, repeatEnd, repeatInterval };
}

/**
 * Edit an event. Editing an occurrence edits the series root; shared fields
 * are copied to every child, and the series is regenerated when its schedule
 * changes. Fixes vs legacy: ownership is enforced, the host is never
 * reassigned to the editor, non-staff edits keep staff-only fields (bonuses,
 * challenge, recurrence) and send the event back to review.
 */
export async function updateEvent(
	actor: Actor,
	id: string,
	input: EventInput
): Promise<EventLean> {
	return await withTransaction(async (session) => {
		const target = await mustLoad(id, session);
		const root = target.parentId
			? await mustLoad(String(target.parentId), session)
			: target;
		if (!canEdit(actor, root)) {
			throw new EventError("FORBIDDEN", "You cannot edit this event");
		}
		const staff = isStaff(actor);
		const { challengeSetId, hostId, hostSteamId, repeatEnd, repeatInterval } =
			privilegedFields(actor, root, input);
		const shared = {
			banner: input.banner,
			canRegister: input.canRegister,
			challengeSetId,
			description: input.description,
			hostId,
			hostSteamId,
			link: input.link,
			repeatEnd,
			repeatInterval,
			serverIp: input.serverIp,
			tags: normalizeTags(input.tags),
			title: input.title,
			// Players' edits go back through review (legacy skipped re-review).
			...(staff || root.deleted ? {} : { pending: true }),
		};

		const scheduleChanged =
			repeatInterval !== root.repeatInterval ||
			!sameTime(repeatEnd, root.repeatEnd) ||
			!sameTime(input.startAt, root.startAt) ||
			!sameTime(input.endAt, root.endAt);

		const updated = await EventModel.findOneAndUpdate(
			{ _id: root._id },
			{ $set: { ...shared, endAt: input.endAt, startAt: input.startAt } },
			{ returnDocument: "after", session }
		).lean<EventLean>();
		if (!updated) {
			throw new EventError("NOT_FOUND", "Event not found");
		}
		await EventModel.updateMany(
			{ parentId: root._id },
			{ $set: shared },
			{ session }
		);

		if (scheduleChanged) {
			await purgeChildren(root._id, session);
			const occurrences = generateOccurrences(
				{ endAt: input.endAt, startAt: input.startAt },
				repeatInterval,
				repeatEnd
			);
			if (occurrences.length > 0) {
				const { _id: _omit, ...rest } = updated;
				await EventModel.insertMany(
					occurrences.map((o) => ({
						...rest,
						...o,
						createdAt: undefined,
						legacyId: undefined,
						parentId: root._id,
						rsvpCounts: { maybe: 0, no: 0, yes: 0 },
						updatedAt: undefined,
						views: 0,
					})),
					{ session }
				);
			}
		}

		if (staff) {
			await EventBoostModel.deleteMany({ eventId: root._id }, { session });
			if (input.boosts.length > 0) {
				await EventBoostModel.insertMany(
					sanitizeBoosts(input.boosts).map((b) => ({
						...b,
						eventId: root._id,
					})),
					{ session }
				);
			}
		}
		return updated;
	});
}

/* ------------------------------- moderation ------------------------------- */

// Host delete and staff reject / restore / approve live in ./moderation.
export { approveEvent, deleteEvent, restoreEvent } from "./moderation";

// Event writes: create / edit (recurring series). Pure DB code (no Hono), so
// it is unit-testable. Moderation lives in ./moderation, RSVPs in ./rsvp,
// views in ./engagement, types and permissions in ./access.
import {
	EventBoostModel,
	EventFeedbackModel,
	EventModel,
	EventRegistrationModel,
	type EventRepeatInterval,
	mongoose,
	UserModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import {
	type Actor,
	canEdit,
	EventError,
	type EventLean,
	isAdmin,
	isHost,
	isStaff,
	mustLoad,
} from "./access";
import { ownPackId, prepareCampaign, saveCampaign } from "./campaign";
import { syncEventPack } from "./campaign-dates";
import { coHostsAfter, takesSelfOff } from "./co-hosts";
import { linkedContractIds } from "./contracts";
import { chargeEventFee } from "./fee";
import { raidTagPolicy } from "./raid-tag";
import { generateOccurrences } from "./schedule";
import { logCreatedForHost, logStaffEdit } from "./staff-log";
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

interface HostFields {
	hostId: ObjectIdT | null;
	hostSteamId: string | null;
}

/**
 * The host a staff member picked (`input.hostId`), or null when they picked
 * none or are not staff. A user id that is not a player is refused.
 */
async function pickedHost(
	actor: Actor,
	input: EventInput,
	session?: Session
): Promise<HostFields | null> {
	if (!(input.hostId && isStaff(actor))) {
		return null;
	}
	const user = await UserModel.findById(input.hostId, { steamId: 1 })
		.session(session ?? null)
		.lean<{ _id: ObjectIdT; steamId?: string | null }>();
	if (!user) {
		throw new EventError("NOT_FOUND", "That host is not a player here");
	}
	return { hostId: user._id, hostSteamId: user.steamId ?? null };
}

/* --------------------------------- create --------------------------------- */

export interface CreateResult {
	childCount: number;
	event: EventLean;
}

/**
 * Create an event (+ generated recurring children + bonuses) atomically.
 * Players' events start pending (moderator review); staff events are public.
 * The contracts of the event become its own pack (./campaign.ts). A player
 * pays the event fee in the same transaction (./fee.ts).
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
	const picked = system ? null : await pickedHost(actor, input);
	const host: HostFields = system
		? { hostId: null, hostSteamId: null }
		: (picked ?? {
				hostId: new ObjectId(actor.userId),
				hostSteamId: actor.steamId ?? null,
			});
	const contractIds = await linkedContractIds(actor, input.contractIds, []);
	const coHostIds = await coHostsAfter(
		actor,
		input.coHostIds,
		null,
		host.hostId
	);
	const prepared = await prepareCampaign(actor, input.campaign, input);
	const rootId = new ObjectId();

	const fields = {
		banner: input.banner,
		canRegister: input.canRegister,
		challengeSetId:
			staff && input.challengeSetId ? new ObjectId(input.challengeSetId) : null,
		coHostIds,
		contractIds,
		description: input.description,
		hostId: host.hostId,
		hostSteamId: host.hostSteamId,
		link: input.link,
		pending: !staff,
		repeatEnd,
		repeatInterval,
		serverIp: input.serverIp,
		tags: normalizeTags(raidTagPolicy(input.tags, staff)),
		title: input.title,
	};

	return await withTransaction(async (session) => {
		const packId = await saveCampaign(
			{ host, packId: null, prepared, rootId, serverIp: input.serverIp },
			session
		);
		const base = {
			...fields,
			challengeSetId: packId ?? fields.challengeSetId,
		};
		const paid = await chargeEventFee(actor, input.gems, rootId, session);
		const { endAt, startAt, title } = input;
		const [root] = await EventModel.create(
			[{ ...base, ...paid, _id: rootId, endAt, startAt }],
			{ session }
		);
		if (!root) {
			throw new Error("Event insert failed");
		}
		const occurrences = generateOccurrences(
			{ endAt, startAt },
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
		await syncEventPack(rootId, { session });
		await logCreatedForHost(actor, { ...host, _id: rootId, title }, session);
		return {
			childCount: occurrences.length,
			event: root.toObject() as unknown as EventLean,
		};
	});
}

/* ---------------------------------- edit ---------------------------------- */

/** Same minute: the form edits whole minutes, so stored seconds are not a change. */
const sameTime = (a?: Date | null, b?: Date | null) =>
	(a ? Math.floor(a.getTime() / 60_000) : null) ===
	(b ? Math.floor(b.getTime() / 60_000) : null);

type Schedule = Pick<
	EventLean,
	"endAt" | "repeatEnd" | "repeatInterval" | "startAt"
>;

const sameSchedule = (a: Schedule, b: Schedule) =>
	a.repeatInterval === b.repeatInterval &&
	sameTime(a.repeatEnd, b.repeatEnd) &&
	sameTime(a.startAt, b.startAt) &&
	sameTime(a.endAt, b.endAt);

/** The event itself, or the series root when it is one of its occurrences. */
async function mustLoadRoot(id: string, session: Session): Promise<EventLean> {
	const target = await mustLoad(id, session);
	return target.parentId
		? await mustLoad(String(target.parentId), session)
		: target;
}

async function purgeChildren(rootId: ObjectIdT, session: Session) {
	const children = await EventModel.find({ parentId: rootId }, { _id: 1 })
		.session(session)
		.lean();
	const ids = children.map((c) => c._id);
	if (ids.length === 0) {
		return 0;
	}
	const ofChildren = { eventId: { $in: ids } };
	await EventRegistrationModel.deleteMany(ofChildren, { session });
	await EventFeedbackModel.deleteMany(ofChildren, { session });
	await EventModel.deleteMany({ _id: { $in: ids } }, { session });
	return ids.length;
}

/**
 * Fields only privileged editors may change; others keep the stored values
 * (legacy wiped challenge / recurrence on non-staff edits and moved the host
 * to whoever edited).
 */
function privilegedFields(
	actor: Actor,
	root: EventLean,
	input: EventInput,
	picked: HostFields | null
) {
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
		} else if (!(hostId || picked)) {
			// Turning "system" off makes the editing admin the host.
			hostId = new ObjectId(actor.userId);
			hostSteamId = actor.steamId ?? null;
		}
	}
	// Staff may hand the event to another host (not while it is hosted by Titan).
	if (picked && !(admin && input.system)) {
		({ hostId, hostSteamId } = picked);
	}
	return { challengeSetId, hostId, hostSteamId, repeatEnd, repeatInterval };
}

/** Only the main host or an admin hands the event over, not a mod who co-hosts. */
function mustKeepHost(actor: Actor, root: EventLean, input: EventInput) {
	if (!input.hostId || isHost(actor, root) || isAdmin(actor)) {
		return;
	}
	// Players' forms may send any host: theirs is ignored, as before.
	if (isStaff(actor) && input.hostId.toLowerCase() !== String(root.hostId)) {
		throw new EventError(
			"FORBIDDEN",
			"Only the main host can give the event to another host"
		);
	}
}

/**
 * The pack of an edited event: its own contracts as the form has them, else
 * `linked`, the pack staff linked by hand.
 */
async function campaignPack(
	{
		host,
		input,
		prepared,
		root,
	}: {
		host: HostFields;
		input: EventInput;
		prepared: Awaited<ReturnType<typeof prepareCampaign>>;
		root: EventLean;
	},
	linked: ObjectIdT | null,
	session: Session
): Promise<ObjectIdT | null> {
	const own = await ownPackId(root, session);
	const packId = await saveCampaign(
		{
			host,
			packId: own,
			prepared,
			rootId: root._id,
			serverIp: input.serverIp,
		},
		session
	);
	if (packId) {
		return packId;
	}
	return own && String(own) === String(linked) ? null : linked;
}

/** Takes a co-host off every date of the series, and changes nothing else. */
async function removeCoHost(
	root: EventLean,
	userId: string,
	session: Session
): Promise<EventLean> {
	await EventModel.updateMany(
		{ $or: [{ _id: root._id }, { parentId: root._id }] },
		{ $pull: { coHostIds: new ObjectId(userId) } },
		{ session }
	);
	return await mustLoad(String(root._id), session);
}

/**
 * Edit an event. Editing an occurrence edits the series root; shared fields
 * are copied to every child, and the series is regenerated when its schedule
 * changes. Fixes vs legacy: ownership is enforced, the host is never
 * reassigned to the editor, non-staff edits keep staff-only fields (bonuses,
 * challenge, recurrence) and send the event back to review. A co-host who
 * takes themself off only leaves: the event stays as it is, still public.
 */
export async function updateEvent(
	actor: Actor,
	id: string,
	input: EventInput
): Promise<EventLean> {
	const prepared = await prepareCampaign(actor, input.campaign, input);
	return await withTransaction(async (session) => {
		const root = await mustLoadRoot(id, session);
		if (!canEdit(actor, root)) {
			throw new EventError("FORBIDDEN", "You cannot edit this event");
		}
		if (takesSelfOff(actor, root, input.coHostIds)) {
			return await removeCoHost(root, actor.userId, session);
		}
		mustKeepHost(actor, root, input);
		const staff = isStaff(actor);
		const picked = await pickedHost(actor, input, session);
		const { hostId, hostSteamId, repeatEnd, repeatInterval, ...privileged } =
			privilegedFields(actor, root, input, picked);
		const contractIds = await linkedContractIds(
			actor,
			input.contractIds,
			root.contractIds ?? [],
			session
		);
		const coHostIds = await coHostsAfter(
			actor,
			input.coHostIds,
			root,
			hostId,
			session
		);
		const challengeSetId = await campaignPack(
			{ host: { hostId, hostSteamId }, input, prepared, root },
			privileged.challengeSetId,
			session
		);
		const shared = {
			banner: input.banner,
			canRegister: input.canRegister,
			challengeSetId,
			coHostIds,
			contractIds,
			description: input.description,
			hostId,
			hostSteamId,
			link: input.link,
			repeatEnd,
			repeatInterval,
			serverIp: input.serverIp,
			tags: normalizeTags(raidTagPolicy(input.tags, staff, root.tags)),
			title: input.title,
			// Players' edits go back through review (legacy skipped re-review).
			...(staff || root.deleted ? {} : { pending: true }),
		};

		const scheduleChanged = !sameSchedule(root, {
			endAt: input.endAt,
			repeatEnd,
			repeatInterval,
			startAt: input.startAt,
		});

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
						// Only the root was paid for.
						feeGems: 0,
						feePaidBy: undefined,
						feeRefundedAt: undefined,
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
			// A strength set by the system stays with its text (#335).
			const before = await EventBoostModel.find({ eventId: root._id })
				.session(session)
				.lean();
			const strengths = new Map(before.map((b) => [b.text, b.strength]));
			await EventBoostModel.deleteMany({ eventId: root._id }, { session });
			if (input.boosts.length > 0) {
				await EventBoostModel.insertMany(
					sanitizeBoosts(input.boosts).map((b) => ({
						...b,
						eventId: root._id,
						strength: strengths.get(b.text) ?? null,
					})),
					{ session }
				);
			}
			const { boosts, endAt, startAt } = input;
			await logStaffEdit(
				actor,
				{ ...root, boosts: before.map((b) => b.text) },
				{ ...shared, boosts: boosts.map((b) => b.text), endAt, startAt },
				session
			);
		}
		await syncEventPack(root._id, { session });
		return updated;
	});
}

/* ------------------------------- moderation ------------------------------- */

// Host delete and staff reject / restore / approve live in ./moderation.
export { approveEvent, deleteEvent, restoreEvent } from "./moderation";

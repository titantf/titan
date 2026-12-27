// The page state of one viewer (GET /api/secret-santa/state). Everything a
// player may know is decided here, in one place: who they give to stays a
// secret until opening day (then name and avatar; the profile link only when
// that profile is public), and their own Santa until they open the parcel.

import { hasRole } from "@hype/auth";
import type {
	SantaEntryView,
	SantaEventView,
	SantaIncomingView,
	SantaOutgoingView,
	SantaPaper,
	SantaParcelItem,
	SantaPerson,
	SantaState,
	SantaViewer,
} from "@hype/contracts/secret-santa";
import { SANTA_PAPERS } from "@hype/contracts/secret-santa";
import {
	ProfileModel,
	SecretSantaEntryModel,
	SecretSantaParcelModel,
} from "@hype/db";
import { createdIsoOf, isoOrNull } from "@hype/db/lib/created-at";

import { shownRole } from "../../lib/staff-buttons";
import { copyViews, type StoredCopy } from "../inventory/item-copies";
import { originOfParcel } from "../inventory/item-origin";
import type { EntryDoc, EventDoc, Id, ParcelDoc, SantaActor } from "./common";
import { loadGiftDefs, toParcelItem } from "./gift-rules";
import { currentEvent, scheduleOf, stageOf } from "./schedule";

const paperOf = (paper: string): SantaPaper =>
	(SANTA_PAPERS as readonly string[]).includes(paper)
		? (paper as SantaPaper)
		: "kraft";

export async function eventView(
	event: EventDoc,
	now: Date
): Promise<SantaEventView> {
	const joinedCount = await SecretSantaEntryModel.countDocuments({
		eventId: event._id,
		state: { $in: ["waiting", "matched"] },
	});
	return {
		cancelReason:
			event.status === "cancelled" ? (event.cancelReason ?? "") : null,
		id: String(event._id),
		joinedCount,
		minItemValueCents: event.minItemValueCents,
		schedule: scheduleOf(event),
		stage: stageOf(event, now),
		year: event.year,
	};
}

/** Opening day has come and the final match has run: secrets are out. */
export const revealed = (event: EventDoc, now: Date): boolean =>
	event.status === "active" &&
	Boolean(event.finalizedAt) &&
	now.getTime() >= event.opensAt.getTime();

/** Name and avatar; the profile link only when the profile is public. */
async function personOf(userId: Id): Promise<SantaPerson> {
	const profile = await ProfileModel.findOne(
		{ userId },
		{ avatar: 1, name: 1, "settings.privateProfile": 1, steamId: 1 }
	).lean<{
		avatar?: string;
		name?: string;
		settings?: { privateProfile?: boolean };
		steamId: string;
	}>();
	return {
		avatar: profile?.avatar ?? "",
		name: profile?.name || "A player",
		profileHref:
			profile && !profile.settings?.privateProfile
				? `/u/${profile.steamId}`
				: null,
	};
}

/**
 * The copies of a parcel: with the recipient once it was opened, marked as
 * this gift, else still the Santa's own.
 */
const copiesOf = (parcel: ParcelDoc): StoredCopy[] => {
	const { recipientId, santaId } = parcel;
	if (parcel.state !== "opened" || !recipientId) {
		return parcel.items.map((copy) => ({ ...copy, userId: santaId }));
	}
	const origin = originOfParcel(
		"SecretSantaParcel",
		santaId,
		parcel.openedAt ?? parcel.createdAt
	);
	return parcel.items.map((copy) => ({ ...copy, origin, userId: recipientId }));
};

/** Parcel contents as `viewerId` sees them (a present unless they wrapped it). */
async function parcelItems(parcels: ParcelDoc[], viewerId: Id) {
	const stored = parcels.flatMap((p) => p.items);
	const [defs, views] = await Promise.all([
		loadGiftDefs(stored.map((i) => i.itemId)),
		copyViews(parcels.flatMap(copiesOf), viewerId),
	]);
	const defOf = new Map(defs.map((d) => [String(d._id), d]));
	const viewOf = new Map(stored.map((item, i) => [item, views[i]]));
	return (parcel: ParcelDoc): SantaParcelItem[] =>
		parcel.items.map((item) =>
			toParcelItem(item, defOf.get(String(item.itemId)), viewOf.get(item))
		);
}

function outgoingView(
	parcel: ParcelDoc,
	event: EventDoc,
	entry: EntryDoc | null,
	items: SantaParcelItem[],
	now: Date
): SantaOutgoingView {
	const canChange =
		event.status === "active" &&
		parcel.state === "wrapped" &&
		stageOf(event, now) === "join";
	return {
		autoDelivered: Boolean(parcel.autoDelivered),
		canChange,
		canUnwrap: canChange && entry?.state === "waiting",
		card: parcel.card,
		id: String(parcel._id),
		items,
		offFeed: Boolean(parcel.offFeed),
		openedAt: isoOrNull(parcel.openedAt),
		paper: paperOf(parcel.paper),
		returnedReason:
			parcel.state === "returned" ? (parcel.returnedReason ?? null) : null,
		state: parcel.state,
		wrappedAt: createdIsoOf(parcel),
	};
}

async function incomingView(
	parcel: ParcelDoc,
	event: EventDoc,
	items: SantaParcelItem[],
	now: Date
): Promise<SantaIncomingView> {
	const opened = parcel.state === "opened";
	return {
		autoDelivered: Boolean(parcel.autoDelivered),
		canOpen: !opened && revealed(event, now),
		card: opened ? parcel.card : null,
		id: String(parcel._id),
		items: opened ? items : null,
		openedAt: isoOrNull(parcel.openedAt),
		paper: paperOf(parcel.paper),
		santa: opened ? await personOf(parcel.santaId) : null,
		state: opened ? "opened" : "wrapped",
	};
}

async function viewerState(
	event: EventDoc | null,
	actor: SantaActor,
	now: Date
): Promise<SantaViewer> {
	const base: SantaViewer = {
		entry: null,
		incoming: null,
		outgoing: null,
		recipient: null,
		staff: hasRole(shownRole(actor.role), "mod"),
	};
	if (!event) {
		return base;
	}
	const open = revealed(event, now);
	const [entry, mine, theirs] = await Promise.all([
		SecretSantaEntryModel.findOne({
			eventId: event._id,
			userId: actor.userId,
		}).lean<EntryDoc>(),
		SecretSantaParcelModel.find({ eventId: event._id, santaId: actor.userId })
			.sort({ _id: -1 })
			.limit(10)
			.lean<ParcelDoc[]>(),
		// The parcel for the viewer shows from opening day: until the final
		// match it may still move to another player.
		open
			? SecretSantaParcelModel.findOne({
					eventId: event._id,
					recipientId: actor.userId,
					state: { $in: ["wrapped", "opened"] },
				}).lean<ParcelDoc>()
			: null,
	]);
	const out = shownOutgoing(mine);
	if (!(entry || out || theirs)) {
		return base;
	}
	const itemsOf = await parcelItems(
		[out, theirs].filter((p) => p !== null),
		actor.userId
	);
	return {
		...base,
		entry: entry ? entryViewOf(entry) : null,
		incoming: theirs
			? await incomingView(theirs, event, itemsOf(theirs), now)
			: null,
		outgoing: out ? outgoingView(out, event, entry, itemsOf(out), now) : null,
		recipient:
			open && entry?.state === "matched" && entry.recipientId
				? await personOf(entry.recipientId)
				: null,
	};
}

/**
 * Why a parcel came back without its giver asking: the event was cancelled,
 * nobody else joined, or it could not be delivered.
 */
const CAME_BACK = new Set(["cancelled", "refused", "solo"]);

/**
 * The viewer's parcel to show: the live one (wrapped or opened), else the one
 * that came back by itself.
 */
function shownOutgoing(mine: ParcelDoc[]): ParcelDoc | null {
	const live = mine.find((p) => p.live);
	if (live) {
		return live;
	}
	return mine.find((p) => CAME_BACK.has(p.returnedReason ?? "")) ?? null;
}

const entryViewOf = (entry: EntryDoc): SantaEntryView => ({
	matchedAt: isoOrNull(entry.matchedAt),
	state: entry.state,
});

/** The whole page state. `actor` is null for a signed-out visitor. */
export async function buildState(
	actor: SantaActor | null,
	now: Date
): Promise<SantaState> {
	const event = await currentEvent(now);
	const [view, mine] = await Promise.all([
		event ? eventView(event, now) : null,
		actor ? viewerState(event, actor, now) : null,
	]);
	return { event: view, now: now.toISOString(), viewer: mine };
}

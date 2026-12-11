// The page state of one viewer (GET /api/secret-santa/state). Everything a
// player may know is decided here, in one place: who they give to (name, wish,
// likes; the profile link only when that profile is public) and, about their
// own Santa, nothing at all until they have opened the parcel.
import { hasRole } from "@hype/auth";
import type {
	SantaEntryView,
	SantaEventView,
	SantaIncomingView,
	SantaLike,
	SantaOutgoingView,
	SantaPaper,
	SantaParcelItem,
	SantaPerson,
	SantaRecipientView,
	SantaState,
	SantaViewer,
} from "@hype/contracts/secret-santa";
import { SANTA_PAPERS } from "@hype/contracts/secret-santa";
import {
	ProfileModel,
	SecretSantaEntryModel,
	SecretSantaParcelModel,
	StoreItemModel,
} from "@hype/db";
import { isObjectIdString } from "@hype/db/lib/text";

import { cleanItemName } from "../commerce/items";
import { threadRefs } from "./chat";
import type {
	EntryDoc,
	EventDoc,
	Id,
	LikeDoc,
	ParcelDoc,
	SantaActor,
} from "./common";
import { checkEligibility, santaBanUntil } from "./entries";
import type { GiftDef } from "./gift-rules";
import { loadGiftDefs, toParcelItem } from "./gift-rules";
import { currentEvent, scheduleOf, stageOf } from "./schedule";

const iso = (date: Date | null | undefined): string | null =>
	date ? date.toISOString() : null;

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
		state: {
			$in: event.matchedAt
				? ["matched", "grinch", "solo"]
				: ["joined", "confirmed"],
		},
	});
	return {
		cancelReason:
			event.status === "cancelled" ? (event.cancelReason ?? "") : null,
		id: String(event._id),
		joinedCount,
		matched: Boolean(event.matchedAt),
		minItemValueCents: event.minItemValueCents,
		relinked: Boolean(event.relinkedAt),
		schedule: scheduleOf(event),
		stage: stageOf(event, now),
		year: event.year,
	};
}

/** Labels (and art) for likes; unknown items are left out. */
async function resolveLikes(groups: LikeDoc[][]): Promise<SantaLike[][]> {
	const ids = [
		...new Set(
			groups
				.flat()
				.filter((l) => l.kind === "item" && isObjectIdString(l.value))
				.map((l) => l.value)
		),
	];
	const items =
		ids.length > 0
			? await StoreItemModel.find(
					{ _id: { $in: ids } },
					{ image: 1, name: 1, quality: 1 }
				).lean<GiftDef[]>()
			: [];
	const byId = new Map(items.map((i) => [String(i._id), i]));
	return groups.map((likes) =>
		likes.flatMap((like): SantaLike[] => {
			if (like.kind === "category") {
				return [
					{
						image: null,
						kind: "category",
						label: like.value,
						quality: null,
						value: like.value,
					},
				];
			}
			const item = byId.get(like.value);
			return item
				? [
						{
							image: item.image ?? "",
							kind: "item",
							label: `${item.quality ?? ""} ${cleanItemName(item.name)}`.trim(),
							quality: item.quality ?? "Common",
							value: like.value,
						},
					]
				: [];
		})
	);
}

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

async function parcelItems(parcels: ParcelDoc[]) {
	const defs = await loadGiftDefs(
		parcels.flatMap((p) => p.items.map((i) => i.itemId))
	);
	const defOf = new Map(defs.map((d) => [String(d._id), d]));
	return (parcel: ParcelDoc): SantaParcelItem[] =>
		parcel.items.map((item) =>
			toParcelItem(item, defOf.get(String(item.itemId)))
		);
}

function outgoingView(
	parcel: ParcelDoc,
	event: EventDoc,
	entry: EntryDoc,
	items: SantaParcelItem[],
	now: Date
): SantaOutgoingView {
	const active = event.status === "active" && parcel.state === "wrapped";
	const canUnwrap =
		active &&
		!event.relinkedAt &&
		now.getTime() < event.giftDeadlineAt.getTime();
	const canRematchChange =
		active &&
		Boolean(event.relinkedAt && entry.rematchedAt) &&
		now.getTime() < event.finalAt.getTime();
	return {
		canChange: canUnwrap || canRematchChange,
		canUnwrap,
		card: parcel.card,
		id: String(parcel._id),
		items,
		openedAt: iso(parcel.openedAt),
		paper: paperOf(parcel.paper),
		returnedReason:
			parcel.state === "returned" ? (parcel.returnedReason ?? null) : null,
		state: parcel.state,
		wrappedAt: parcel.createdAt.toISOString(),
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
		canOpen:
			!opened &&
			event.status === "active" &&
			Boolean(event.relinkedAt) &&
			now.getTime() >= event.opensAt.getTime(),
		card: opened ? parcel.card : null,
		id: String(parcel._id),
		items: opened ? items : null,
		openedAt: iso(parcel.openedAt),
		paper: paperOf(parcel.paper),
		santa: opened ? await personOf(parcel.santaId) : null,
		state: opened ? "opened" : "wrapped",
	};
}

async function recipientView(
	event: EventDoc,
	entry: EntryDoc,
	ownLikes: LikeDoc[]
): Promise<{ likes: SantaLike[]; recipient: SantaRecipientView | null }> {
	const theirs =
		entry.state === "matched" && entry.recipientId
			? await SecretSantaEntryModel.findOne(
					{ eventId: event._id, userId: entry.recipientId },
					{ likes: 1, wish: 1 }
				).lean<Pick<EntryDoc, "likes" | "wish">>()
			: null;
	const [likes, theirLikes] = await resolveLikes([
		ownLikes,
		theirs?.likes ?? [],
	]);
	return {
		likes: likes ?? [],
		recipient:
			theirs && entry.recipientId
				? {
						...(await personOf(entry.recipientId)),
						likes: theirLikes ?? [],
						wish: theirs.wish,
					}
				: null,
	};
}

async function viewerState(
	event: EventDoc | null,
	actor: SantaActor,
	score: number,
	now: Date
): Promise<SantaViewer> {
	const [eligibility, banUntil, entry] = await Promise.all([
		checkEligibility(actor, score, now),
		santaBanUntil(actor.userId, now),
		event
			? SecretSantaEntryModel.findOne({
					eventId: event._id,
					userId: actor.userId,
				}).lean<EntryDoc>()
			: null,
	]);
	const base: SantaViewer = {
		banUntil: iso(banUntil),
		eligibility,
		entry: null,
		incoming: null,
		outgoing: null,
		recipient: null,
		staff: hasRole(actor.role, "mod"),
		threads: [],
	};
	if (!(event && entry)) {
		return base;
	}
	const [{ likes, recipient }, mine, theirs] = await Promise.all([
		recipientView(event, entry, entry.likes),
		SecretSantaParcelModel.find({ eventId: event._id, santaId: actor.userId })
			.sort({ _id: -1 })
			.limit(10)
			.lean<ParcelDoc[]>(),
		// The parcel for the viewer is shown only once the cycle is re-linked:
		// before that it may still move to another player.
		event.relinkedAt && entry.state === "matched"
			? SecretSantaParcelModel.findOne({
					eventId: event._id,
					recipientId: actor.userId,
					state: { $in: ["wrapped", "opened"] },
				}).lean<ParcelDoc>()
			: null,
	]);
	const out = shownOutgoing(mine);
	const itemsOf = await parcelItems([out, theirs].filter((p) => p !== null));
	// Only a parcel the viewer has opened reveals its Santa (also in the chat).
	const revealed = new Set(
		theirs?.state === "opened" ? [String(theirs.santaId)] : []
	);
	const wasMatched = entry.order !== null && entry.order !== undefined;
	return {
		...base,
		entry: entryViewOf(entry, event, likes),
		incoming: theirs
			? await incomingView(theirs, event, itemsOf(theirs), now)
			: null,
		outgoing: out ? outgoingView(out, event, entry, itemsOf(out), now) : null,
		recipient,
		threads: wasMatched
			? await threadRefs(event, actor.userId, revealed, now)
			: [],
	};
}

/**
 * The viewer's parcel to show: the live one (wrapped or opened), else the one
 * that came back because the event was cancelled or nobody else gave.
 */
function shownOutgoing(mine: ParcelDoc[]): ParcelDoc | null {
	const live = mine.find((p) => p.live);
	if (live) {
		return live;
	}
	const back = mine.find(
		(p) => p.returnedReason === "cancelled" || p.returnedReason === "solo"
	);
	return back ?? null;
}

function entryViewOf(
	entry: EntryDoc,
	event: EventDoc,
	likes: SantaLike[]
): SantaEntryView {
	// Confirmed too late to be matched: the same as not confirming.
	const late = entry.state === "confirmed" && Boolean(event.matchedAt);
	return {
		confirmedAt: iso(entry.confirmedAt),
		likes,
		rematched: Boolean(entry.rematchedAt),
		state: late ? "dropped" : entry.state,
		wish: entry.wish,
	};
}

/** The whole page state. `viewer` is null for a signed-out visitor. */
export async function buildState(
	viewer: { actor: SantaActor; score: number } | null,
	now: Date
): Promise<SantaState> {
	const event = await currentEvent(now);
	const [view, mine] = await Promise.all([
		event ? eventView(event, now) : null,
		viewer ? viewerState(event, viewer.actor, viewer.score, now) : null,
	]);
	return { event: view, now: now.toISOString(), viewer: mine };
}

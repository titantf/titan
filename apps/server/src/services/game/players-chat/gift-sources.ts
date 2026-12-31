// The kinds of gift `!gifts` knows (#1934): how to list the ones that wait
// for a player and how to open one. Each kind calls the services of its
// website page, which hold the rules and hand the gift over exactly once; a
// repeat only reads back what was in it. A refusal is a DomainError with the
// website's words (./gifts.ts turns it into an answer).
import { PRESENT_NAME } from "@hype/contracts/gift-wrap";
import type { OfferSide, TradeOffer } from "@hype/contracts/market";
import type { SantaIncomingView } from "@hype/contracts/secret-santa";
import { afterTradeTax } from "@hype/contracts/trade-tax-limits";
import { BirthdayGiftModel, InventoryItemModel, type mongoose } from "@hype/db";
import { formatCredits } from "@hype/db/lib/wallet";
import type { GameGift, GameGiftKind } from "@hype/game-contract";

import type { GiftDoc } from "../../birthday-gifts/common";
import { openGift } from "../../birthday-gifts/open";
import { giftDtos } from "../../birthday-gifts/views";
import { wrapViews } from "../../inventory/copy-marks";
import { unwrapItem } from "../../inventory/gift-wrap";
import type { StoredItemWrap } from "../../inventory/item-gateway-wrap";
import { loadOwned } from "../../inventory/items";
import { isWrapped } from "../../inventory/wrapped";
import { displayName } from "../../market/common";
import { getOffer, listOffers } from "../../market/trade-views";
import { acceptOffer } from "../../market/trades";
import type { SantaActor } from "../../secret-santa/common";
import { openParcel } from "../../secret-santa/delivery";
import { buildState } from "../../secret-santa/views";

/** Most gifts of one kind in a list. */
const PER_KIND = 20;
/** Trade offers read to find the ones that ask for nothing back. */
const OFFERS_READ = 50;

const SECRET_SANTA = "Your Secret Santa";
const HIDDEN_GIVER = "A secret admirer";

/** The website account of the player who opens. */
export interface GiftOwner {
	name: string;
	steamId: string;
	userId: string;
}

/** A gift that is open: just now, or (`already`) before this request. */
export interface OpenedGift {
	already: boolean;
	contents: string;
	from: string;
	note: string;
}

export interface GiftSource {
	list: (owner: GiftOwner, now: Date) => Promise<GameGift[]>;
	/** Null when no such gift waits for the owner. */
	open: (owner: GiftOwner, id: string, now: Date) => Promise<OpenedGift | null>;
}

const itemNames = (items: readonly { name: string }[] | undefined): string =>
	(items ?? []).map((item) => item.name).join(", ");

/* --- birthday presents --- */

const birthday: GiftSource = {
	list: async (owner) => {
		const docs = await BirthdayGiftModel.find({
			receiverId: owner.userId,
			state: "wrapped",
		})
			.sort({ _id: -1 })
			.limit(PER_KIND)
			.lean<GiftDoc[]>();
		const gifts = await giftDtos(docs, "received");
		return gifts.map((gift) => ({
			from: gift.from.name,
			id: gift.id,
			kind: "birthday",
			label: "Birthday present",
		}));
	},
	open: async (owner, id, now) => {
		const already = await BirthdayGiftModel.exists({
			_id: id,
			receiverId: owner.userId,
			state: "opened",
		});
		const gift = await openGift(owner, id, now);
		return {
			already: already !== null,
			contents: itemNames(gift.contents?.items),
			from: gift.from.name,
			note: gift.note,
		};
	},
};

/* --- Secret Santa --- */

const santaActor = (owner: GiftOwner): SantaActor => ({
	...owner,
	role: "user",
});

async function santaParcel(
	owner: GiftOwner,
	now: Date
): Promise<SantaIncomingView | null> {
	const state = await buildState(santaActor(owner), now);
	return state.viewer?.incoming ?? null;
}

const santa: GiftSource = {
	list: async (owner, now) => {
		const parcel = await santaParcel(owner, now);
		return parcel?.state === "wrapped" && parcel.canOpen
			? [
					{
						from: SECRET_SANTA,
						id: parcel.id,
						kind: "santa",
						label: "Secret Santa parcel",
					},
				]
			: [];
	},
	open: async (owner, id, now) => {
		const before = await santaParcel(owner, now);
		if (before?.id !== id) {
			return null;
		}
		const already = before.state === "opened";
		if (!already) {
			await openParcel(santaActor(owner), now);
		}
		const parcel = already ? before : await santaParcel(owner, now);
		return {
			already,
			contents: itemNames(parcel?.items ?? undefined),
			from: parcel?.santa?.name ?? SECRET_SANTA,
			note: parcel?.card ?? "",
		};
	},
};

/* --- presents in the inventory (Gift Wrap) --- */

interface PresentRow {
	_id: mongoose.Types.ObjectId;
	userId: mongoose.Types.ObjectId;
	wrap: StoredItemWrap;
}

const giversOf = async (
	rows: Parameters<typeof wrapViews>[0],
	owner: GiftOwner
): Promise<string[]> => {
	const views = await wrapViews(rows, { id: owner.userId });
	return views.map((view) => view?.by?.name ?? HIDDEN_GIVER);
};

const wrap: GiftSource = {
	// A present the player wrapped is one to send, not one that waits.
	list: async (owner) => {
		const rows = await InventoryItemModel.find(
			{
				userId: owner.userId,
				wrap: { $ne: null },
				"wrap.by": { $ne: owner.userId },
			},
			{ userId: 1, wrap: 1 }
		)
			.sort({ _id: -1 })
			.limit(PER_KIND)
			.lean<PresentRow[]>();
		const givers = await giversOf(rows, owner);
		return rows.map((row, i) => ({
			from: givers[i] ?? HIDDEN_GIVER,
			id: String(row._id),
			kind: "wrap",
			label: PRESENT_NAME,
		}));
	},
	open: async (owner, id) => {
		const { item, row } = await loadOwned(owner, id);
		const contents = displayName(item.name);
		if (!isWrapped(row)) {
			const wasPresent =
				row.origin?.kind === "gift" && row.origin.via === "gift_wrap";
			return wasPresent
				? { already: true, contents, from: "", note: "" }
				: null;
		}
		if (String(row.wrap?.by) === owner.userId) {
			return null;
		}
		const [from] = await giversOf([row as PresentRow], owner);
		await unwrapItem(owner, id);
		return { already: false, contents, from: from ?? HIDDEN_GIVER, note: "" };
	},
};

/* --- gift offers --- */

export const gives = (side: OfferSide): boolean =>
	side.items.length > 0 || side.credits > 0 || side.gems > 0;

/** As in "Gifts for you" on the website: something for nothing. */
const isGiftFor = (owner: GiftOwner, trade: TradeOffer): boolean =>
	trade.partner.user.userId === owner.userId &&
	gives(trade.sender) &&
	!gives(trade.partner);

/** What is on one side of an offer, on one line. */
export const sideWords = (side: OfferSide): string =>
	[
		...side.items.map(({ item }) => item?.name ?? "an item"),
		...(side.credits > 0 ? [`$${formatCredits(side.credits)} credits`] : []),
		...(side.gems > 0 ? [`${side.gems} gems`] : []),
	].join(", ");

/** What the player gets from an offer: after the trade tax (#147). */
export const giftWords = ({ sender, taxPercent = 0 }: TradeOffer): string =>
	`${sideWords(afterTradeTax(sender, taxPercent))}${taxPercent > 0 ? ` after ${taxPercent}% tax` : ""}`;

const offer: GiftSource = {
	list: async (owner, now) => {
		const { items } = await listOffers(
			owner.userId,
			"received",
			undefined,
			OFFERS_READ
		);
		return items
			.filter((o) => isGiftFor(owner, o) && new Date(o.expiresAt) > now)
			.slice(0, PER_KIND)
			.map((o) => ({
				from: o.sender.user.name,
				id: o.id,
				kind: "offer",
				label: `Gift: ${giftWords(o)}`,
			}));
	},
	open: async (owner, id) => {
		// The menu says "gift", so an offer that asks for something back is
		// never accepted here.
		const found = await getOffer(owner.userId, id);
		const already = found.status === "accepted";
		if (!(isGiftFor(owner, found) && (already || found.status === "pending"))) {
			return null;
		}
		if (!already) {
			await acceptOffer(owner, id, found.taxPercent, found.looks);
		}
		return {
			already,
			contents: giftWords(found),
			from: found.sender.user.name,
			note: found.message,
		};
	},
};

export const GIFT_SOURCES: Record<GameGiftKind, GiftSource> = {
	birthday,
	offer,
	santa,
	wrap,
};

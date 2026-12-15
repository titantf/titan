// Shared pieces of the birthday gift services: the error class, the lean
// document shape, the actor and the item history reference of a gift.
//
//   ./window.ts      when a friend's birthday gift window is open (pure)
//   ./rules.ts       the two refusal seams: contents and the transfer check
//   ./eligibility.ts who may send to whom (friends, birthday, once a year)
//   ./contents.ts    the only code that moves a gift's items
//   ./send.ts        wrap and send          ./open.ts     unwrap
//   ./returns.ts     back to the sender (staff, receiver's account gone)
//   ./views.ts       DTOs and lists         ./friends.ts  friends to gift
//   ./notices.ts     the notifications      ./alerts.ts   the hourly job
import type {
	BirthdayGiftReturnReason,
	BirthdayGiftState,
	BirthdayWrap,
} from "@hype/contracts/birthday-gifts";
import { DomainError } from "@hype/contracts/errors";
import { mongoose } from "@hype/db";

import type { WrappedCopy } from "../inventory/item-gateway-parcel";

export type ObjectId = mongoose.Types.ObjectId;
export type Session = mongoose.ClientSession;
export type Id = string | ObjectId;

export const toObjectId = (id: Id): ObjectId =>
	typeof id === "string" ? new mongoose.Types.ObjectId(id) : id;

export class BirthdayGiftError extends DomainError {
	declare readonly status: 400 | 403 | 404 | 409;
}

/** The signed-in player acting. */
export interface GiftActor {
	name: string;
	steamId: string;
	userId: Id;
}

/** A gift as stored (BirthdayGiftModel, lean). */
export interface GiftDoc {
	_id: ObjectId;
	birthdayYear: number;
	createdAt: Date;
	items: (WrappedCopy & { valueCents?: number | null })[];
	note: string;
	openedAt?: Date | null;
	receiverId: ObjectId;
	receiverSteamId: string;
	returnedAt?: Date | null;
	returnedReason?: BirthdayGiftReturnReason | null;
	senderId: ObjectId;
	senderSteamId: string;
	state: BirthdayGiftState;
	wrap: BirthdayWrap;
}

/** The gift as the item history names it. */
export const giftRef = (giftId: Id) => ({ id: giftId, type: "BirthdayGift" });

export const giftError = (
	status: 400 | 403 | 404 | 409,
	code: string,
	message: string,
	details?: unknown
) => new BirthdayGiftError(status, code, message, details);

export const alreadySentError = () =>
	giftError(
		409,
		"ALREADY_SENT",
		"You already sent them a gift for this birthday."
	);

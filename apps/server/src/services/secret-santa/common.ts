// Shared pieces of the Secret Santa services: the error class, lean document
// shapes, server-side constants and the notification helper.
import { DomainError } from "@hype/contracts/errors";
import type { mongoose } from "@hype/db";
import { NotificationModel } from "@hype/db";

import {
	BUY_GEMS_PER_REFINED,
	SELL_GEM_CREDIT_CENTS,
} from "../commerce/constants";

export type ObjectId = mongoose.Types.ObjectId;
export type Session = mongoose.ClientSession;
export type Id = string | ObjectId;

/**
 * Default per-item minimum, "about 1 refined": one Refined Metal buys
 * BUY_GEMS_PER_REFINED (900) gems, and a gem is worth SELL_GEM_CREDIT_CENTS
 * (30 cents of credits), so 900 × 30 = 27 000 cents ($270.00 credits). Each
 * event stores its own `minItemValueCents` (this is the default), which root
 * can change from the staff panel.
 */
export const SANTA_MIN_ITEM_VALUE_CENTS =
	BUY_GEMS_PER_REFINED * SELL_GEM_CREDIT_CENTS;

/** Upper bound of a staff-set minimum ($100 000.00). */
export const SANTA_MIN_ITEM_VALUE_CAP = 10_000_000;

/**
 * Items that stand in for currency and cannot be given: gift cards
 * (`Item_Gift<N>`, credits), Titan+ passes (`Item_GiftPlus`), EXP packs
 * (`Item_EXPPack<N>`, XP) and refund tickets (`Item_Refund`, credits).
 * Matched on StoreItem.function.
 */
export const SANTA_BLOCKED_FUNCTION_RE = /gift|exppack|refund/iu;

/** Path every Secret Santa notification links to. */
export const SANTA_PATH = "/secret-santa";

export class SantaError extends DomainError {
	declare readonly status: 400 | 403 | 404 | 409;
	constructor(
		status: SantaError["status"],
		code: string,
		message: string,
		details?: unknown
	) {
		super(status, code, message, details);
		this.name = "SantaError";
	}
}

/** The signed-in player. */
export interface SantaActor {
	name: string;
	role: string;
	steamId: string;
	userId: string;
}

export interface EventDoc {
	_id: ObjectId;
	cancelReason?: string | null;
	confirmClosesAt: Date;
	deliverAt: Date;
	deliveredAt?: Date | null;
	finalAt: Date;
	giftDeadlineAt: Date;
	matchedAt?: Date | null;
	minItemValueCents: number;
	notices?: Record<string, Date>;
	opensAt: Date;
	relinkedAt?: Date | null;
	seed?: string | null;
	signupClosesAt: Date;
	signupOpensAt: Date;
	status: "active" | "cancelled";
	year: number;
}

export interface LikeDoc {
	kind: "category" | "item";
	value: string;
}

export interface EntryDoc {
	_id: ObjectId;
	confirmedAt?: Date | null;
	eventId: ObjectId;
	likes: LikeDoc[];
	order?: number | null;
	originalRecipientId?: ObjectId | null;
	recipientId?: ObjectId | null;
	rematchedAt?: Date | null;
	santaId?: ObjectId | null;
	state: "joined" | "confirmed" | "dropped" | "matched" | "grinch" | "solo";
	steamId: string;
	userId: ObjectId;
	wish: string;
}

export interface ParcelItemDoc {
	inventoryItemId: ObjectId;
	itemId: ObjectId;
	legacyId?: number | string | null;
	level?: number | null;
	paidPrice?: number | null;
	quantity?: number | null;
	serial?: number | null;
	valueCents?: number | null;
}

export interface ParcelDoc {
	_id: ObjectId;
	autoDelivered?: boolean;
	card: string;
	createdAt: Date;
	eventId: ObjectId;
	items: ParcelItemDoc[];
	live?: boolean;
	openedAt?: Date | null;
	paper: string;
	recipientId: ObjectId;
	returnedAt?: Date | null;
	returnedReason?: string | null;
	santaId: ObjectId;
	santaSteamId: string;
	state: "wrapped" | "opened" | "returned";
}

export interface ThreadDoc {
	_id: ObjectId;
	closedAt?: Date | null;
	eventId: ObjectId;
	notifiedRecipientAt?: Date | null;
	notifiedSantaAt?: Date | null;
	recipientId: ObjectId;
	reportedAt?: Date | null;
	reportedBy?: ObjectId[];
	santaId: ObjectId;
}

export const sameId = (a: unknown, b: unknown): boolean =>
	a !== null && a !== undefined && String(a) === String(b);

const MONTHS = [
	"Jan",
	"Feb",
	"Mar",
	"Apr",
	"May",
	"Jun",
	"Jul",
	"Aug",
	"Sep",
	"Oct",
	"Nov",
	"Dec",
] as const;

/** "21 Dec 2026, 00:00 UTC": schedule times in notifications are always UTC. */
export function utcLabel(date: Date): string {
	const two = (n: number) => String(n).padStart(2, "0");
	const month = MONTHS[date.getUTCMonth()] ?? "";
	return `${date.getUTCDate()} ${month} ${date.getUTCFullYear()}, ${two(date.getUTCHours())}:${two(date.getUTCMinutes())} UTC`;
}

export interface SantaNotice {
	message: string;
	recipientId: Id;
	title: string;
	/** Machine type, `santa.<what>`. */
	type: string;
}

/**
 * Insert notifications (inside the caller's transaction when `session` is
 * given). They never carry a `senderId`: a notice about a parcel or a chat
 * message must not name the Santa.
 */
export async function santaNotify(
	notices: SantaNotice[],
	session?: Session | null
): Promise<void> {
	if (notices.length === 0) {
		return;
	}
	await NotificationModel.insertMany(
		notices.map((n) => ({
			category: "system" as const,
			message: n.message,
			payload: { href: SANTA_PATH },
			recipientId: n.recipientId,
			title: n.title,
			type: n.type,
		})),
		session ? { session } : {}
	);
}

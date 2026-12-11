// Supply Store staff tools for offers: create, edit, end now, restock. Every
// change writes a staff log row with the values before and after, in the
// same transaction as the change. Who may sell what: ./offer-items.
import type { SupplyAdminOffer } from "@hype/contracts/supply";
import { SUPPLY_MAX_STOCK } from "@hype/contracts/supply";
import { SupplyOfferModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import type { StaffActor } from "../../admin/logs";
import { logStaffAction } from "../../admin/logs";
import { CommerceError } from "../errors";
import type { ClientSession } from "../types";
import type { OfferLean } from "./dto";
import { isLimited } from "./dto";
import type { OfferLineInput } from "./offer-items";
import { assertOfferItems, rootOnly } from "./offer-items";
import { adminOfferDto } from "./offer-list";
import { offerNotFound } from "./offers";

export interface SupplyStaff {
	actor: StaffActor;
	isRoot: boolean;
}

const priceText = (currency: string, price: number) =>
	currency === "gems" ? `${price} gems` : `$${(price / 100).toFixed(2)}`;
const dateText = (date: Date | null | undefined) =>
	date ? new Date(date).toISOString() : "none";

function assertWindow(startsAt: Date, endsAt: Date | null | undefined) {
	if (endsAt && new Date(endsAt).getTime() <= new Date(startsAt).getTime()) {
		throw new CommerceError(
			400,
			"INVALID_WINDOW",
			"The sale must end after it starts"
		);
	}
}

export interface CreateOfferInput {
	currency: "credits" | "gems";
	deliveryHours: number;
	endsAt: Date | null;
	exclusive: boolean;
	items: OfferLineInput[];
	perPlayerLimit: number | null;
	pitch: string;
	price: number;
	sort: number;
	startsAt?: Date | null;
	stockTotal: number | null;
	title: string;
}

export async function createOffer(
	staff: SupplyStaff,
	input: CreateOfferInput,
	now = new Date()
): Promise<SupplyAdminOffer> {
	const startsAt = input.startsAt ?? now;
	assertWindow(startsAt, input.endsAt);
	const { names, valueItems } = await assertOfferItems(
		input.items,
		staff.isRoot
	);
	const offer = await withTransaction(async (session) => {
		const [doc] = await SupplyOfferModel.create(
			[
				{
					createdById: staff.actor.id,
					currency: input.currency,
					deliveryHours: input.deliveryHours,
					endsAt: input.endsAt,
					exclusive: input.exclusive,
					items: input.items,
					perPlayerLimit: input.perPlayerLimit,
					pitch: input.pitch,
					price: input.price,
					sort: input.sort,
					startsAt,
					stockRemaining: input.stockTotal ?? 0,
					stockTotal: input.stockTotal,
					title: input.title,
					valueItems,
				},
			],
			{ session }
		);
		if (!doc) {
			throw new Error("supply offer insert failed");
		}
		await logStaffAction(
			staff.actor,
			`created supply offer "${input.title}" (${String(doc._id)}): ${names} for ${priceText(input.currency, input.price)}, stock ${input.stockTotal ?? "unlimited"}, on sale ${dateText(startsAt)} to ${dateText(input.endsAt)}, limit per player ${input.perPlayerLimit ?? "none"}, delivery ${input.deliveryHours} h, exclusive ${input.exclusive ? "yes" : "no"}`,
			{ session }
		);
		return doc.toObject() as unknown as OfferLean;
	});
	return adminOfferDto(offer, now);
}

const EDITABLE = [
	"title",
	"pitch",
	"price",
	"startsAt",
	"endsAt",
	"perPlayerLimit",
	"deliveryHours",
	"exclusive",
	"sort",
] as const;
type EditableKey = (typeof EDITABLE)[number];
export type OfferPatch = Partial<Pick<OfferLean, EditableKey>>;

const show = (key: EditableKey, offer: OfferLean, value: unknown): string => {
	if (key === "price") {
		return priceText(offer.currency, Number(value));
	}
	if (value instanceof Date) {
		return value.toISOString();
	}
	return value === null || value === undefined ? "none" : String(value);
};

const time = (value: unknown): number | null =>
	value ? new Date(value as Date).getTime() : null;

const same = (a: unknown, b: unknown): boolean =>
	a instanceof Date || b instanceof Date
		? time(a) === time(b)
		: (a ?? null) === (b ?? null);

/** The offer inside `session`; an offer of value items is root only to change. */
async function offerForChange(
	offerId: string,
	staff: SupplyStaff,
	session: ClientSession,
	{ rootForValue = true } = {}
): Promise<OfferLean> {
	const offer = await SupplyOfferModel.findById(offerId, null, {
		session,
	}).lean<OfferLean>();
	if (!offer) {
		throw offerNotFound();
	}
	if (rootForValue && offer.valueItems && !staff.isRoot) {
		throw rootOnly(
			"This offer holds gift cards, Titan+ passes or EXP packs: only root can change it"
		);
	}
	return offer;
}

/**
 * Edit the text and the terms of an offer. Its items, currency and stock are
 * fixed (restock adds units). Orders already placed keep the price they paid.
 */
export async function updateOffer(
	staff: SupplyStaff,
	offerId: string,
	patch: OfferPatch,
	now = new Date()
): Promise<SupplyAdminOffer> {
	const updated = await withTransaction(async (session) => {
		const before = await offerForChange(offerId, staff, session);
		const set: Record<string, unknown> = {};
		const changes: string[] = [];
		for (const key of EDITABLE) {
			const next = patch[key];
			if (next === undefined || same(before[key], next)) {
				continue;
			}
			set[key] = next;
			changes.push(
				`${key} ${show(key, before, before[key])} → ${show(key, before, next)}`
			);
		}
		assertWindow(
			(set.startsAt as Date | undefined) ?? before.startsAt,
			"endsAt" in set ? (set.endsAt as Date | null) : before.endsAt
		);
		const after = changes.length
			? await SupplyOfferModel.findOneAndUpdate(
					{ _id: before._id },
					{ $set: set },
					{ returnDocument: "after", session }
				).lean<OfferLean>()
			: before;
		await logStaffAction(
			staff.actor,
			`edited supply offer "${before.title}" (${String(before._id)}): ${changes.join(", ") || "no change"}`,
			{ session }
		);
		return after ?? before;
	});
	return adminOfferDto(updated, now);
}

/** End the sale now. Orders already placed are still delivered. */
export async function endOffer(
	staff: SupplyStaff,
	offerId: string,
	reason: string,
	now = new Date()
): Promise<SupplyAdminOffer> {
	const ended = await withTransaction(async (session) => {
		// Ending only stops sales, so an admin may end any offer.
		const before = await offerForChange(offerId, staff, session, {
			rootForValue: false,
		});
		const after = await SupplyOfferModel.findOneAndUpdate(
			{
				$or: [{ endsAt: null }, { endsAt: { $gt: now } }],
				_id: before._id,
			},
			{ $set: { endsAt: now } },
			{ returnDocument: "after", session }
		).lean<OfferLean>();
		if (!after) {
			throw new CommerceError(
				409,
				"ALREADY_ENDED",
				"This offer has already ended"
			);
		}
		await logStaffAction(
			staff.actor,
			`ended supply offer "${before.title}" (${String(before._id)}): endsAt ${dateText(before.endsAt)} → ${dateText(now)}; reason: ${reason}`,
			{ session }
		);
		return after;
	});
	return adminOfferDto(ended, now);
}

/** Put `amount` more units on sale (offers with counted stock only). */
export async function restockOffer(
	staff: SupplyStaff,
	offerId: string,
	amount: number,
	reason: string,
	now = new Date()
): Promise<SupplyAdminOffer> {
	const restocked = await withTransaction(async (session) => {
		const before = await offerForChange(offerId, staff, session);
		if (!isLimited(before)) {
			throw new CommerceError(
				400,
				"NOT_LIMITED",
				"This offer has unlimited stock"
			);
		}
		const after = await SupplyOfferModel.findOneAndUpdate(
			{
				_id: before._id,
				stockTotal: { $lte: SUPPLY_MAX_STOCK - amount, $ne: null },
			},
			{
				$inc: { stockRemaining: amount, stockTotal: amount },
				$set: { soldOutAt: null },
			},
			{ returnDocument: "after", session }
		).lean<OfferLean>();
		if (!after) {
			throw new CommerceError(
				400,
				"STOCK_TOO_LARGE",
				`An offer holds at most ${SUPPLY_MAX_STOCK} units`
			);
		}
		await logStaffAction(
			staff.actor,
			`restocked supply offer "${before.title}" (${String(before._id)}) by ${amount}: total ${before.stockTotal} → ${after.stockTotal}, remaining ${before.stockRemaining ?? 0} → ${after.stockRemaining ?? 0}; reason: ${reason}`,
			{ session }
		);
		return after;
	});
	return adminOfferDto(restocked, now);
}

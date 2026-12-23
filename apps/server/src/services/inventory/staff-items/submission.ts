// From a workshop submission to a store item: the picker of item
// submissions, the prefilled draft (nothing is saved), and the create that
// records the submission on the item's history and, when asked, accepts the
// submission in the SAME transaction (both happen or neither). Accepting an
// item submission in the workshop lists it in the shop the same way (#646):
// ./workshop-accept.
import { normalizeItemDescription } from "@hype/contracts/item-description";
import { normalizeQuality } from "@hype/contracts/items";
import {
	ITEM_FUNCTION_FORMATS,
	ITEM_KIND_BY_ID,
	itemKindOf,
} from "@hype/contracts/staff-item-kinds";
import {
	STAFF_ITEM_DEFAULTS,
	STAFF_ITEM_FIELD_BY_KEY,
	STAFF_ITEM_PRICE_MAX,
	type StaffItemValues,
} from "@hype/contracts/staff-item-registry";
import type {
	StaffItemDraft,
	StaffItemSaveInput,
	StaffItemSaveResult,
	StaffSubmissionPick,
} from "@hype/contracts/staff-items";
import { isWorkshopItemCategory } from "@hype/contracts/workshop-destinations";
import { workshopItemImage } from "@hype/contracts/workshop-item-image";
import {
	type mongoose,
	ProfileModel,
	StoreItemChangeModel,
	WorkshopSubmissionModel,
} from "@hype/db";
import { escapeRegex } from "@hype/db/lib/text";

import { acceptSubmission } from "../../workshop/submissions";
import { slotsForType } from "../catalog";
import type { ItemActor } from "./audit";
import { createStaffItem } from "./mutations";
import { functionProblem, STAFF_ITEM_TYPES, StaffItemError } from "./rules";
import { giveCreatorCopy } from "./workshop-creator-copy";
import { holdForFiles, requestItemPublish } from "./workshop-hold";
import {
	placeItem,
	planPlacement,
	WORKSHOP_DEFAULT_PRICE,
} from "./workshop-place";

export { WORKSHOP_DEFAULT_PRICE } from "./workshop-place";

type ObjectId = mongoose.Types.ObjectId;

type Session = mongoose.ClientSession;

const PICKER_MAX = 20;
const USABLE_RESULTS = ["accepted", "pending"];
const NOT_DELETED = { deleted: { $in: [false, null] } };
const LEADING_HASH = /^#/u;

export interface SubmissionDoc {
	_id: ObjectId;
	createdAt?: Date | null;
	deleted?: boolean | null;
	itemDescription?: string | null;
	itemFunction?: string | null;
	itemImage?: string | null;
	itemName?: string | null;
	itemPrice?: number | null;
	itemRarity?: string | null;
	itemType?: string | null;
	result?: string | null;
	thumbnail?: string | null;
	title: string;
	type?: string | null;
	userId: ObjectId;
}

const submissionNotFound = () =>
	new StaffItemError(
		404,
		"SUBMISSION_NOT_FOUND",
		"This workshop submission does not exist."
	);

/** Only item submissions that are pending or accepted can become an item. */
function assertUsable(doc: SubmissionDoc | null): SubmissionDoc {
	if (!doc || doc.deleted) {
		throw submissionNotFound();
	}
	if (doc.type !== "Item") {
		throw new StaffItemError(
			409,
			"SUBMISSION_NOT_AN_ITEM",
			"Only item submissions can become a store item."
		);
	}
	if (!USABLE_RESULTS.includes(doc.result ?? "pending")) {
		throw new StaffItemError(
			409,
			"SUBMISSION_CLOSED",
			"This submission was closed. Only pending and accepted submissions can become an item."
		);
	}
	return doc;
}

async function authorNames(userIds: ObjectId[]): Promise<Map<string, string>> {
	const profiles = await ProfileModel.find(
		{ userId: { $in: userIds } },
		{ name: 1, userId: 1 }
	).lean<{ name?: string; userId: unknown }[]>();
	return new Map(
		profiles.map((profile) => [String(profile.userId), profile.name ?? ""])
	);
}

/** Item ids already made from these submissions, by submission id. */
export async function usedBy(
	submissionIds: ObjectId[]
): Promise<Map<string, string>> {
	const rows = await StoreItemChangeModel.find(
		{ submissionId: { $in: submissionIds } },
		{ itemId: 1, submissionId: 1 }
	).lean();
	return new Map(
		rows.map((row) => [String(row.submissionId), String(row.itemId)])
	);
}

/** GET /items/submissions?q: pending and accepted item submissions, newest first. */
export async function listItemSubmissions(
	q: string | undefined
): Promise<StaffSubmissionPick[]> {
	const filter: Record<string, unknown> = {
		...NOT_DELETED,
		result: { $in: USABLE_RESULTS },
		type: "Item",
	};
	if (q) {
		filter.title = { $options: "i", $regex: escapeRegex(q) };
	}
	const docs = await WorkshopSubmissionModel.find(filter)
		.sort({ createdAt: -1 })
		.limit(PICKER_MAX)
		.lean<SubmissionDoc[]>();
	const [authors, used] = await Promise.all([
		authorNames(docs.map((doc) => doc.userId)),
		usedBy(docs.map((doc) => doc._id)),
	]);
	return docs.map((doc) => ({
		author: authors.get(String(doc.userId)) ?? "Unknown",
		createdAt: doc.createdAt ? new Date(doc.createdAt).toISOString() : null,
		id: String(doc._id),
		image: doc.itemImage || doc.thumbnail || "",
		itemName: doc.itemName ?? "",
		itemRarity: doc.itemRarity ?? "",
		itemType: doc.itemType ?? "",
		result: doc.result ?? "pending",
		title: doc.title,
		usedByItemId: used.get(String(doc._id)) ?? null,
	}));
}

const hex = (value: string | undefined): string =>
	(value ?? "").trim().replace(LEADING_HASH, "").toUpperCase();

/**
 * The store function of a submission. The workshop designer stores a name
 * dye as "BLU,RED"; the game reads "RED,BLU", so the two are swapped here.
 */
export function functionFromSubmission(
	type: string,
	itemFunction: string,
	notes: string[]
): string {
	const kind = itemKindOf(type, "");
	const { input } = ITEM_KIND_BY_ID[kind];
	if (input !== "color" && input !== "twoColors") {
		return "";
	}
	const parts = itemFunction.split(",").map(hex);
	const fn =
		input === "twoColors" ? `${parts[1] ?? ""},${parts[0] ?? ""}` : parts[0];
	if (!(fn && ITEM_FUNCTION_FORMATS[input]?.test(fn))) {
		notes.push(
			"The colours of the submission could not be read. Pick them again."
		);
		return "";
	}
	if (input === "twoColors") {
		notes.push(
			"Check the two name colours: the workshop stores BLU first and the game reads RED first, so they were swapped for you."
		);
	}
	return fn;
}

/** The editor's starting values for a submission (pure). */
export function draftValues(doc: SubmissionDoc): {
	notes: string[];
	values: StaffItemValues;
} {
	const notes: string[] = [];
	const wantedType = (doc.itemType ?? "").trim();
	const type = STAFF_ITEM_TYPES.includes(wantedType)
		? wantedType
		: STAFF_ITEM_DEFAULTS.type;
	if (type !== wantedType) {
		notes.push(
			`The submission's type "${wantedType || "none"}" is not an item type. Pick the type.`
		);
	}
	const quality = normalizeQuality(doc.itemRarity);
	if (!quality) {
		notes.push("The submission has no valid rarity. Pick the quality.");
	}
	// The item's own picture, never the Workshop thumbnail (#1364).
	const picture = workshopItemImage(type, doc.itemImage);
	if (picture.problem) {
		notes.push(`${picture.problem} Add the item's picture.`);
	}
	const suggested = Math.trunc(doc.itemPrice ?? 0);
	const price = Math.min(Math.max(suggested, 0), STAFF_ITEM_PRICE_MAX);
	if (price > 0) {
		notes.push("The price is the submitter's suggestion. Set the real price.");
	}
	return {
		notes,
		values: {
			...STAFF_ITEM_DEFAULTS,
			// Older submissions hold raw CRLF (#1257): LF once, then the limit.
			description: normalizeItemDescription(doc.itemDescription)
				.slice(0, STAFF_ITEM_FIELD_BY_KEY.description.max)
				.trim(),
			function: functionFromSubmission(type, doc.itemFunction ?? "", notes),
			image: (picture.image ?? "").slice(0, STAFF_ITEM_FIELD_BY_KEY.image.max),
			loadoutSlot: slotsForType(type)[0]?.slot ?? 0,
			name: (doc.itemName || doc.title).slice(
				0,
				STAFF_ITEM_FIELD_BY_KEY.name.max
			),
			price,
			quality: quality ?? STAFF_ITEM_DEFAULTS.quality,
			type,
		},
	};
}

/** POST /items/from-submission/:submissionId: the prefilled draft. */
export async function draftFromSubmission(
	submissionId: string
): Promise<StaffItemDraft> {
	const doc = assertUsable(
		await WorkshopSubmissionModel.findById(submissionId).lean<SubmissionDoc>()
	);
	const [authors, used] = await Promise.all([
		authorNames([doc.userId]),
		usedBy([doc._id]),
	]);
	return {
		...draftValues(doc),
		submission: {
			author: authors.get(String(doc.userId)) ?? "Unknown",
			id: String(doc._id),
			result: doc.result ?? "pending",
			title: doc.title,
			usedByItemId: used.get(String(doc._id)) ?? null,
		},
	};
}

/**
 * POST /items with `submissionId`: create the item, record the submission on
 * its history row and, with `acceptSubmission`, accept a pending submission
 * through the workshop's own service, all in one transaction. A second item
 * from the same submission is refused (unique index), so "save and accept"
 * happens at most once however often it is sent.
 */
export async function createItemFromSubmission(
	actor: ItemActor,
	input: StaffItemSaveInput,
	submissionId: string
): Promise<StaffItemSaveResult> {
	let accepted = false;
	// Accepting here also puts it where it was meant to go (#1352): the
	// item is the editor's, the Supply Store offer or battle pass reward
	// follows the submission's destination.
	const before =
		await WorkshopSubmissionModel.findById(submissionId).lean<SubmissionDoc>();
	const publishes = input.acceptSubmission || before?.result === "accepted";
	// Only the owner role sets a price: another's is not held back but
	// refused with the item, as it always is.
	const hold = await holdForFiles(
		submissionId,
		publishes && actor.isRoot ? (input.price ?? 0) : 0
	);
	const plan =
		input.acceptSubmission && before && before.result !== "accepted"
			? await planPlacement(before, STAFF_ITEM_DEFAULTS)
			: null;
	const link = async (session: Session) => {
		const doc = assertUsable(
			await WorkshopSubmissionModel.findById(submissionId)
				.session(session)
				.lean<SubmissionDoc>()
		);
		accepted = doc.result === "accepted";
		if (input.acceptSubmission && !accepted) {
			await acceptSubmission(
				{ id: actor.id, role: actor.role, steamId: actor.steamId ?? null },
				submissionId,
				session
			);
			accepted = true;
			if (plan) {
				await placeItem(session, plan, submissionId, actor.id);
			}
		}
		if (accepted) {
			await requestItemPublish(session, submissionId, hold);
			await giveCreatorCopy(session, submissionId);
		}
	};
	const saved = await createStaffItem(
		actor,
		hold.heldPrice === null ? input : { ...input, price: hold.price },
		{ inTransaction: link, submissionId }
	);
	return { ...saved, submission: { accepted, id: submissionId } };
}

/** Kinds the game cannot use without a function: no function, no listing. */
const NEEDS_FUNCTION = new Set([
	"color",
	"material",
	"ragdoll",
	"sound",
	"soundSeconds",
	"sprite",
	"twoColors",
]);

/** Reason on the history row of an item listed by a workshop accept. */
export const WORKSHOP_LISTING_REASON = "Accepted in the workshop";

/**
 * The store function of an accepted submission. The workshop designer
 * writes the store's own format (../../workshop/submission-rules), Name
 * Dyes RED first since the name tag release; colours lose a "#" and are
 * upper-cased. A function the kind registry cannot read becomes "".
 */
export function listingFunction(type: string, itemFunction: string): string {
	const { input } = ITEM_KIND_BY_ID[itemKindOf(type, "")];
	const fn =
		input === "color" || input === "twoColors"
			? itemFunction.split(",").map(hex).join(",")
			: itemFunction.trim();
	return functionProblem(type, fn) === null ? fn : "";
}

type WorkshopListing =
	| { problem: null; values: StaffItemValues }
	| { problem: string; values: null };

const notListable = (problem: string): WorkshopListing => ({
	problem,
	values: null,
});

/**
 * The store item an item submission is listed as: its own name, text,
 * picture, rarity, type, function and price, 420.00 credits when it has none
 * (pure). A type must be one of the shop's categories, or the item would be
 * in no category on the site or in game. Otherwise `problem` says why it
 * cannot be sold as it is: not an item, not a shop category, or a kind whose
 * function is missing or unreadable.
 */
export function workshopListing(doc: SubmissionDoc): WorkshopListing {
	const wantedType = (doc.itemType ?? "").trim();
	if (doc.type !== "Item") {
		return notListable("It is not an item.");
	}
	// The shop's categories, the ones the Workshop offers (#1344).
	if (!isWorkshopItemCategory(wantedType)) {
		return notListable(
			`Its type "${wantedType || "none"}" is not a shop category.`
		);
	}
	const { values } = draftValues(doc);
	// Its picture is generated on accept; one that cannot be is refused, so
	// staff are told instead of the thumbnail standing in (#1364).
	const picture = workshopItemImage(values.type, doc.itemImage);
	if (picture.problem) {
		return notListable(picture.problem);
	}
	const fn = listingFunction(values.type, doc.itemFunction ?? "");
	const { input } = ITEM_KIND_BY_ID[itemKindOf(values.type, fn)];
	if (fn === "" && NEEDS_FUNCTION.has(input)) {
		return notListable(
			"The colour, sound or picture the game uses is missing or cannot be read."
		);
	}
	const price = values.price > 0 ? values.price : WORKSHOP_DEFAULT_PRICE;
	return { problem: null, values: { ...values, function: fn, price } };
}

/** The listing's values, or null when it cannot be sold as it is. */
export function listingOf(doc: SubmissionDoc): StaffItemValues | null {
	return workshopListing(doc).values;
}

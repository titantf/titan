// From a workshop submission to a store item: the picker of item
// submissions, the prefilled draft (nothing is saved), the create that records
// an accepted submission on the item's history, and the values staff put to
// the vote for a pending one. The vote that accepts it lists it in the shop
// (#646): ./workshop-accept.
import { normalizeItemDescription } from "@hype/contracts/item-description";
import { itemEffectOf } from "@hype/contracts/item-effects";
import { parsePaintSpec } from "@hype/contracts/item-paint";
import { normalizeQuality } from "@hype/contracts/items";
import { ITEM_KIND_BY_ID, itemKindOf } from "@hype/contracts/staff-item-kinds";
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
import {
	formatTitleGradient,
	parseTitleGradient,
} from "@hype/contracts/title-gradient";
import {
	isWorkshopItemCategory,
	WORKSHOP_DEFAULT_PRICE,
} from "@hype/contracts/workshop-destinations";
import { workshopItemImage } from "@hype/contracts/workshop-item-image";
import { workshopDecisionOf } from "@hype/contracts/workshop-item-types";
import {
	type mongoose,
	ProfileModel,
	StoreItemChangeModel,
	WorkshopSubmissionModel,
} from "@hype/db";
import { escapeRegex } from "@hype/db/lib/text";
import { withTransaction } from "@hype/db/lib/tx";

import {
	changeWorkshopReview,
	openWorkshopReview,
} from "../../workshop-reviews/store";
import { slotsForType } from "../catalog";
import type { ItemActor } from "./audit";
import { checkNewStaffItem, createStaffItem } from "./mutations";
import { functionProblem, STAFF_ITEM_TYPES, StaffItemError } from "./rules";
import { giveCreatorCopy } from "./workshop-creator-copy";
import { holdForFiles, requestItemPublish } from "./workshop-hold";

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
 * The store function of a submission. The workshop designer writes the
 * store's own format (../../workshop/submission-rules): Name Dyes RED first,
 * a Title one colour or a gradient spec. Colours lose a "#" and are
 * upper-cased. A function the game cannot read becomes "".
 */
export function listingFunction(type: string, itemFunction: string): string {
	const { input } = ITEM_KIND_BY_ID[itemKindOf(type, "")];
	const text = itemFunction.trim();
	const gradient = parseTitleGradient(text);
	let fn = text;
	if (gradient) {
		fn = formatTitleGradient(gradient);
	} else if (input === "color" || input === "twoColors") {
		fn = text.split(",").map(hex).join(",");
	} else if (input === "paint") {
		fn = parsePaintSpec(text) ?? text;
	}
	return functionProblem(type, fn) === null ? fn : "";
}

/** The function of the editor's draft, with a note when it is unreadable. */
function draftFunction(
	type: string,
	itemFunction: string,
	notes: string[]
): string {
	const fn = listingFunction(type, itemFunction);
	if (itemFunction.trim() && !fn) {
		notes.push(
			"The colour, sound or text of the submission could not be read. Set it again."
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
	const picture = workshopItemImage(type, doc.itemImage, doc.itemFunction);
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
			function: draftFunction(type, doc.itemFunction ?? "", notes),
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

/** Waiting for the staff vote (#1824). */
const isPending = (doc: Pick<SubmissionDoc, "result">) =>
	(doc.result ?? "pending") === "pending";

/**
 * POST /items with `submissionId`: create the item from an accepted
 * submission and record the submission on its history row, in one
 * transaction. A second item from the same submission is refused (unique
 * index). One that waits for staff is accepted by their vote only, which
 * makes the item: `proposeItemForSubmission` sets its values.
 */
export async function createItemFromSubmission(
	actor: ItemActor,
	input: StaffItemSaveInput,
	submissionId: string
): Promise<StaffItemSaveResult> {
	// Checked with its price, before that is held back: one the item cannot have,
	// or that is not the actor's to set, is refused now and not when it is
	// published.
	const { after } = checkNewStaffItem(actor, input);
	const hold = await holdForFiles(submissionId, after);
	const link = async (session: Session) => {
		const doc = assertUsable(
			await WorkshopSubmissionModel.findById(submissionId)
				.session(session)
				.lean<SubmissionDoc>()
		);
		if (isPending(doc)) {
			throw new StaffItemError(
				409,
				"SUBMISSION_IN_REVIEW",
				"Staff vote on this submission. Put your values to the vote instead."
			);
		}
		await requestItemPublish(session, submissionId, hold);
		await giveCreatorCopy(session, submissionId);
	};
	const saved = await createStaffItem(
		actor,
		{ ...input, ...hold.prices },
		{ inTransaction: link, submissionId }
	);
	return { ...saved, submission: { id: submissionId } };
}

/**
 * PUT /items/from-submission/:submissionId: the values a pending submission
 * goes in the shop with when the staff vote accepts it. They clear the votes
 * given so far. Never by its creator, whatever their role.
 */
export async function proposeItemForSubmission(
	actor: ItemActor,
	input: StaffItemSaveInput,
	submissionId: string
): Promise<{ reviewId: string }> {
	checkNewStaffItem(actor, input);
	return await withTransaction(async (session) => {
		const doc = assertUsable(
			await WorkshopSubmissionModel.findById(submissionId)
				.session(session)
				.lean<SubmissionDoc>()
		);
		if (String(doc.userId) === actor.id) {
			throw new StaffItemError(
				403,
				"OWN_SUBMISSION",
				"You made this one, so other staff decide what goes live."
			);
		}
		if (!isPending(doc)) {
			throw new StaffItemError(
				409,
				"SUBMISSION_NOT_IN_REVIEW",
				"This submission is not waiting for a staff vote any more."
			);
		}
		const now = new Date();
		const reviewId = await openWorkshopReview(
			{
				creatorId: doc.userId,
				kind: "submission",
				subjectId: doc._id,
				title: doc.title,
			},
			now,
			session
		);
		await changeWorkshopReview(
			doc._id,
			{
				by: actor.id,
				note: `${actor.name} changed the values it goes live with.`,
				proposal: { item: input },
			},
			now,
			session
		);
		return { reviewId };
	});
}

/** Kinds the game cannot use without a function: no function, no listing. */
const NEEDS_FUNCTION = new Set([
	"afkSprite",
	"backbling",
	"color",
	"material",
	"miniHat",
	"paint",
	"ragdoll",
	"sound",
	"soundSeconds",
	"sprite",
	"twoColors",
]);

/** Reason on the history row of an item listed by a workshop accept. */
export const WORKSHOP_LISTING_REASON = "Accepted in the workshop";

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
 * (pure). A type must be one the Workshop takes (#1344), all of them shop
 * categories, or the item would be in no category on the site or in game.
 * Otherwise `problem` says why it cannot be sold as it is: not an item, not
 * such a type, a type staff have work on first, or a kind whose function is
 * missing or unreadable.
 */
export function workshopListing(doc: SubmissionDoc): WorkshopListing {
	const wantedType = (doc.itemType ?? "").trim();
	if (doc.type !== "Item") {
		return notListable("It is not an item.");
	}
	const decision = workshopDecisionOf(wantedType);
	if (!isWorkshopItemCategory(wantedType)) {
		return notListable(
			decision?.how === "closed"
				? `Its type "${wantedType}" is not taken from players. ${decision.reason}`
				: `Its type "${wantedType || "none"}" is not a shop category.`
		);
	}
	const { values } = draftValues(doc);
	// Its picture is generated on accept; one that cannot be is refused, so
	// staff are told instead of the thumbnail standing in (#1364).
	const picture = workshopItemImage(
		values.type,
		doc.itemImage,
		doc.itemFunction
	);
	if (picture.problem) {
		return notListable(picture.problem);
	}
	const fn = listingFunction(values.type, doc.itemFunction ?? "");
	if (fn === "" && decision?.how === "form" && decision.staffStep) {
		return notListable(decision.staffStep);
	}
	const { input } = ITEM_KIND_BY_ID[itemKindOf(values.type, fn)];
	if (fn === "" && (NEEDS_FUNCTION.has(input) || itemEffectOf(values.type))) {
		return notListable(
			"The colour, text, sound or picture the game uses is missing or cannot be read."
		);
	}
	const price = values.price > 0 ? values.price : WORKSHOP_DEFAULT_PRICE;
	return { problem: null, values: { ...values, function: fn, price } };
}

/** The listing's values, or null when it cannot be sold as it is. */
export function listingOf(doc: SubmissionDoc): StaffItemValues | null {
	return workshopListing(doc).values;
}

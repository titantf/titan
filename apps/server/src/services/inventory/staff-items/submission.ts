// From a workshop submission to a store item: the picker of item
// submissions, the prefilled draft (nothing is saved), and the create that
// records the submission on the item's history and, when asked, accepts the
// submission in the SAME transaction (both happen or neither).
import { normalizeQuality } from "@hype/contracts/items";
import {
	ITEM_FUNCTION_FORMATS,
	ITEM_KIND_BY_ID,
	itemKindOf,
} from "@hype/contracts/staff-item-kinds";
import type { StaffItemValues } from "@hype/contracts/staff-item-registry";
import {
	STAFF_ITEM_DEFAULTS,
	STAFF_ITEM_FIELD_BY_KEY,
	STAFF_ITEM_PRICE_MAX,
} from "@hype/contracts/staff-item-registry";
import type {
	StaffItemDraft,
	StaffItemSaveInput,
	StaffItemSaveResult,
	StaffSubmissionPick,
} from "@hype/contracts/staff-items";
import type { mongoose } from "@hype/db";
import {
	ProfileModel,
	StoreItemChangeModel,
	WorkshopSubmissionModel,
} from "@hype/db";
import { escapeRegex } from "@hype/db/lib/text";

import { acceptSubmission } from "../../workshop/submissions";
import { slotsForType } from "../catalog";
import type { ItemActor } from "./audit";
import { createStaffItem } from "./mutations";
import { STAFF_ITEM_TYPES, StaffItemError } from "./rules";

type ObjectId = mongoose.Types.ObjectId;

type Session = mongoose.ClientSession;

const PICKER_MAX = 20;
const USABLE_RESULTS = ["accepted", "pending"];
const NOT_DELETED = { deleted: { $in: [false, null] } };
const LEADING_HASH = /^#/u;

interface SubmissionDoc {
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
async function usedBy(submissionIds: ObjectId[]): Promise<Map<string, string>> {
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
	const suggested = Math.trunc(doc.itemPrice ?? 0);
	const price = Math.min(Math.max(suggested, 0), STAFF_ITEM_PRICE_MAX);
	if (price > 0) {
		notes.push("The price is the submitter's suggestion. Set the real price.");
	}
	return {
		notes,
		values: {
			...STAFF_ITEM_DEFAULTS,
			description: (doc.itemDescription ?? "").slice(
				0,
				STAFF_ITEM_FIELD_BY_KEY.description.max
			),
			function: functionFromSubmission(type, doc.itemFunction ?? "", notes),
			image: (doc.itemImage || doc.thumbnail || "").slice(
				0,
				STAFF_ITEM_FIELD_BY_KEY.image.max
			),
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
		}
	};
	const saved = await createStaffItem(actor, input, {
		inTransaction: link,
		submissionId,
	});
	return { ...saved, submission: { accepted, id: submissionId } };
}

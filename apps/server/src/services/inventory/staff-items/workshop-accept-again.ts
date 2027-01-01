// Accepting a Workshop item again after staff took it down (#679). Its store
// item is there already: it gets what changed meanwhile (#6579), its files are
// asked to be published, and it is back in the shop once they are out.
import {
	diffStaffItem,
	type StaffItemFieldChange,
	type StaffItemFieldKey,
	type StaffItemValues,
} from "@hype/contracts/staff-item-registry";
import type { StaffItemSaveInput } from "@hype/contracts/staff-items";
import {
	acceptedItemImage,
	workshopItemImage,
} from "@hype/contracts/workshop-item-image";
import {
	mongoose,
	StoreItemModel,
	WorkshopChangelogModel,
	WorkshopPlacementModel,
	WorkshopPublishModel,
	WorkshopSubmissionModel,
} from "@hype/db";

import { requestPublish } from "../../workshop/publish/request";
import { type ItemActor, NO_COPIES } from "./audit";
import { type StaffItemDoc, valuesOf } from "./dto";
import { splitInput, updateStaffItem } from "./mutations";
import { checkEdit } from "./rules";
import { type SubmissionDoc, usedBy, workshopListing } from "./submission";
import { giveCreatorCopy } from "./workshop-creator-copy";
import { holdForFiles } from "./workshop-hold";

type Session = mongoose.ClientSession;
type Values = Partial<StaffItemValues>;

/** They voted on these values: no second question about what they do. */
const FLAGS = {
	confirmFree: true,
	confirmOwned: true,
	reason: "Accepted in the Workshop again",
};

const PRICES: readonly StaffItemFieldKey[] = [
	"currency",
	"currencyPrice",
	"price",
];

/** What the place an item went to decides (./workshop-place): it stays. */
const KEPT_BY_PLACE: Readonly<Record<string, readonly StaffItemFieldKey[]>> = {
	battlepass: PRICES,
	chest: ["quality"],
	supply: PRICES,
};

async function withoutPlaced(
	submissionId: mongoose.Types.ObjectId,
	values: Values,
	session: Session | null
): Promise<Values> {
	const placed = await WorkshopPlacementModel.findOne(
		{ placedAt: { $ne: null }, submissionId },
		{ destination: 1 }
	)
		.session(session)
		.lean<{ destination: string }>();
	const [place = ""] = (placed?.destination ?? "").split(":");
	const kept: readonly string[] = KEPT_BY_PLACE[place] ?? [];
	return Object.fromEntries(
		Object.entries(values).filter(([key]) => !kept.includes(key))
	) as Values;
}

/** The values staff put to the vote, never with the Workshop thumbnail. */
function staffValues(
	doc: SubmissionDoc,
	before: StaffItemValues,
	fromStaff: StaffItemSaveInput
): Values {
	const { image, ...values } = splitInput(fromStaff).values;
	if (image === undefined) {
		return values;
	}
	const { function: fn, type } = { ...before, ...values };
	const shown = acceptedItemImage(type, image, doc, fn).image;
	return shown === null ? values : { ...values, image: shown };
}

/**
 * What its creator made of it since it was taken down; nothing when it was not
 * edited, so what staff set on the item stays. Its price is always theirs.
 */
async function creatorValues(
	doc: SubmissionDoc,
	before: StaffItemValues,
	session: Session | null
): Promise<Values> {
	const removal = await WorkshopPublishModel.findOne(
		{ submissionId: doc._id, wanted: "removed" },
		{ requestedAt: 1 }
	)
		.session(session)
		.lean<{ requestedAt: Date }>();
	const edited =
		removal &&
		(await WorkshopChangelogModel.exists({
			createdAt: { $gt: removal.requestedAt },
			workshopId: doc._id,
		}).session(session));
	const { values } = workshopListing(doc);
	if (!(edited && values)) {
		return {};
	}
	const { type } = values;
	const sameKind = type === before.type;
	// A drawn picture follows the type and the function; staff's own one stays.
	const newPicture =
		!sameKind ||
		values.function !== before.function ||
		workshopItemImage(type, doc.itemImage, doc.itemFunction).how === "own";
	return {
		description: values.description,
		function: values.function,
		name: values.name,
		quality: values.quality,
		type,
		...(newPicture ? { image: values.image } : {}),
		...(sameKind ? {} : { loadoutSlot: values.loadoutSlot }),
	};
}

export interface ItemUpdate {
	before: StaffItemValues;
	changes: StaffItemFieldChange[];
	itemId: string;
}

/**
 * What accepting it again changes on its store item: the values staff put to
 * the vote, else its creator's edits. Null when no item was made from it.
 * Throws when the item cannot have them. Call it before the publishing is
 * asked for: that forgets when the item was taken down.
 */
export async function planItemUpdate(
	submissionId: string,
	fromStaff: StaffItemSaveInput | null,
	session: Session | null = null
): Promise<ItemUpdate | null> {
	const _id = new mongoose.Types.ObjectId(submissionId);
	const itemId = (await usedBy([_id])).get(submissionId);
	if (!itemId) {
		return null;
	}
	const doc = await WorkshopSubmissionModel.findById(_id)
		.session(session)
		.lean<SubmissionDoc>();
	const item = await StoreItemModel.findById(itemId)
		.session(session)
		.lean<StaffItemDoc>();
	if (!(doc && item)) {
		return null;
	}
	const before = valuesOf(item);
	const wanted = fromStaff
		? staffValues(doc, before, fromStaff)
		: await creatorValues(doc, before, session);
	const values = await withoutPlaced(_id, wanted, session);
	const changes = diffStaffItem(before, values);
	if (changes.length > 0) {
		checkEdit({
			after: { ...before, ...values },
			before,
			changes,
			creating: false,
			flags: FLAGS,
			isRoot: true,
			owned: NO_COPIES,
		});
	}
	return { before, changes, itemId };
}

/** In the vote's transaction: update its item, then publish it again. */
export async function acceptAgain(
	actor: ItemActor,
	submissionId: string,
	fromStaff: StaffItemSaveInput | null,
	session: Session
): Promise<void> {
	const update = await planItemUpdate(submissionId, fromStaff, session);
	if (!update) {
		return;
	}
	const { before, changes, itemId } = update;
	const values = Object.fromEntries(
		changes.map(({ after, field }) => [field, after])
	) as Values;
	// Without a price it may not be retired yet: a new one waits for its files.
	const priced = before.price > 0 || before.currencyPrice > 0;
	const { prices, ...hold } = await holdForFiles(
		submissionId,
		priced ? {} : { ...before, ...values }
	);
	if (changes.length > 0) {
		await updateStaffItem(
			{ ...actor, isRoot: true },
			itemId,
			{ ...values, ...prices, ...FLAGS },
			{ session }
		);
	}
	await requestPublish(session, { ...hold, itemId, submissionId });
	await giveCreatorCopy(session, submissionId);
}

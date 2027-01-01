// Create, edit and revert of a store item by staff. One path for all three:
// the function string is written by the server when the request names a
// kind, the values are diffed against what is stored, checked by ./rules,
// saved with `save()` (so the validate hook keeps `searchName` right) and
// recorded by ./audit, all in one transaction.
import { normalizeItemDescription } from "@hype/contracts/item-description";
import { itemKindOf } from "@hype/contracts/staff-item-kinds";
import {
	diffStaffItem,
	STAFF_ITEM_DEFAULTS,
	STAFF_ITEM_FIELD_KEYS,
	type StaffItemFieldChange,
	type StaffItemFieldKey,
	type StaffItemValues,
} from "@hype/contracts/staff-item-registry";
import type {
	StaffItemChangeAction,
	StaffItemFunctionSpec,
	StaffItemRecord,
	StaffItemSaveInput,
} from "@hype/contracts/staff-items";
import { mongoose, StoreItemChangeModel, StoreItemModel } from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { withTransaction } from "@hype/db/lib/tx";

import {
	type ItemActor,
	invalidateItemCaches,
	NO_COPIES,
	recordChange,
} from "./audit";
import { copiesInPlay } from "./copies";
import { type StaffItemDoc, toStaffItemRecord, valuesOf } from "./dto";
import { assertSeen, assertStillLast } from "./edit-conflict";
import { assertMayCostGems } from "./gem-reward-guard";
import {
	buildFunction,
	checkEdit,
	type EditFlags,
	StaffItemError,
	staffItemNotFound,
} from "./rules";
import { assertManagedTitleEdit, assertNotCommunityWords } from "./title-guard";

type ObjectId = mongoose.Types.ObjectId;
type Session = mongoose.ClientSession;

export interface SavedItem {
	changes: StaffItemFieldChange[];
	item: StaffItemRecord;
}

interface SplitInput {
	/** The values this write expects to replace (./edit-conflict). */
	expected?: Partial<StaffItemValues>;
	flags: EditFlags;
	spec: StaffItemFunctionSpec | undefined;
	values: Partial<StaffItemValues>;
}

/**
 * Split a request body into the registry's values, the kind picker choice
 * and the flags. With a `functionSpec` the server writes the function itself
 * and a raw `function` in the same body is ignored.
 */
export function splitInput(input: StaffItemSaveInput): SplitInput {
	const values: Record<string, unknown> = {};
	for (const key of STAFF_ITEM_FIELD_KEYS) {
		if (input[key] !== undefined) {
			values[key] = input[key];
		}
	}
	if (input.functionSpec) {
		values.function = buildFunction(input.functionSpec);
	}
	if (typeof values.description === "string") {
		// One stored form (#1257), so a CRLF copy of the same text is no edit.
		values.description = normalizeItemDescription(values.description);
	}
	return {
		expected: input.seen,
		flags: {
			confirmFree: input.confirmFree,
			confirmOwned: input.confirmOwned,
			reason: input.reason,
		},
		spec: input.functionSpec,
		values: values as Partial<StaffItemValues>,
	};
}

/** The kind the picker named must be the kind the item ends up as. */
function assertSpecKind(
	spec: StaffItemFunctionSpec | undefined,
	after: StaffItemValues
): void {
	if (!spec || after.function === "") {
		return;
	}
	if (itemKindOf(after.type, after.function) !== spec.kind) {
		throw new StaffItemError(
			400,
			"ITEM_KIND_MISMATCH",
			`An item of type ${after.type} with the function "${after.function}" is not the kind that was picked. Check the type.`
		);
	}
}

interface EditMeta {
	action: StaffItemChangeAction;
	/** The change a revert undoes ended a daily deal. */
	dailyDeal?: boolean;
	revertOf?: mongoose.Types.ObjectId;
}

/**
 * A limit on an item that had none: its copies are counted from now (#5799).
 * Undo of "limit off" puts the old limit back, so that one keeps its count.
 */
const startsLimit = (
	changes: readonly StaffItemFieldChange[],
	{ action }: EditMeta
): boolean =>
	action === "edit" &&
	changes.some(
		({ before, field }) => field === "shopLimit" && Number(before) <= 0
	);

/** Apply `values` to an existing item (edit and revert share this). */
async function applyEdit(
	actor: ItemActor,
	id: string,
	input: SplitInput,
	meta: EditMeta,
	joined?: Session
): Promise<SavedItem> {
	const exists = await StoreItemModel.exists({ _id: id });
	if (!exists) {
		throw staffItemNotFound();
	}
	// Counted before the transaction: it is the number staff confirm and the
	// number written to the history, not a lock.
	const owned = await copiesInPlay(exists._id as ObjectId);
	const edit = async (session: Session) => {
		const doc = await StoreItemModel.findById(id).session(session);
		if (!doc) {
			throw staffItemNotFound();
		}
		const before = valuesOf(doc.toObject() as unknown as StaffItemDoc);
		const after = { ...before, ...input.values };
		const changes = diffStaffItem(before, input.values);
		if (changes.length === 0) {
			if (meta.action === "revert") {
				throw new StaffItemError(
					409,
					"NOTHING_TO_REVERT",
					meta.dailyDeal
						? "The sale was a daily deal, and a daily deal does not come back."
						: "The item already has these values."
				);
			}
			return { changes, doc: doc.toObject() };
		}
		const assertExpected =
			meta.action === "revert" ? assertStillLast : assertSeen;
		assertExpected(changes, input.expected ?? {});
		assertSpecKind(input.spec, after);
		assertManagedTitleEdit(doc, changes, actor.isRoot);
		await assertNotCommunityWords(
			{ ...after, titleKey: doc.titleKey },
			changes,
			session
		);
		const verdict = checkEdit({
			after,
			before,
			changes,
			creating: false,
			flags: input.flags,
			isRoot: actor.isRoot,
			owned,
		});
		await assertMayCostGems(
			{ _id: doc._id, legacyId: doc.legacyId },
			after,
			changes,
			session
		);
		doc.set(
			Object.fromEntries(changes.map((change) => [change.field, change.after]))
		);
		if (startsLimit(changes, meta)) {
			doc.limitSold = 0;
			doc.limitStartedAt = new Date();
		}
		// save(), not an update query: the validate hook derives searchName.
		await doc.save({ session });
		await recordChange(session, actor, {
			action: meta.action,
			changes,
			item: { _id: doc._id, name: doc.name, quality: doc.quality },
			owned,
			reason: verdict.reason,
			revertOf: meta.revertOf,
		});
		return { changes, doc: doc.toObject() };
	};
	const saved = await (joined ? edit(joined) : withTransaction(edit));
	if (!joined && saved.changes.length > 0) {
		invalidateItemCaches();
	}
	return {
		changes: saved.changes,
		item: toStaffItemRecord(saved.doc as unknown as StaffItemDoc),
	};
}

/**
 * PATCH /items/:id. Refused (409 ITEM_CHANGED) when a field it changes no
 * longer holds the value the editor loaded (`seen`). With `session` it joins
 * the caller's transaction, and the caller clears the item caches
 * (`invalidateItemCaches`) once it is committed.
 */
export function updateStaffItem(
	actor: ItemActor,
	id: string,
	input: StaffItemSaveInput,
	{ session }: { session?: Session } = {}
): Promise<SavedItem> {
	return applyEdit(actor, id, splitInput(input), { action: "edit" }, session);
}

const REVERTABLE: readonly string[] = ["edit", "bulk", "revert"];

/**
 * POST /items/:id/changes/:changeId/revert: put the changed fields back to
 * their values before that change. It is an edit like any other: the same
 * checks, confirmations and reason, and its own history row. Refused (409
 * CHANGED_SINCE) when one of the fields was changed again since: the newer
 * value would be lost without a word (#5797). A daily deal does
 * not come back: the change took the item out of the deals, so nothing would
 * ever end it again (./audit). The item then has no sale.
 */
export async function revertStaffItemChange(
	actor: ItemActor,
	id: string,
	changeId: string,
	flags: EditFlags
): Promise<SavedItem> {
	const change = await StoreItemChangeModel.findOne({
		_id: changeId,
		itemId: id,
	}).lean();
	if (!change) {
		throw new StaffItemError(
			404,
			"CHANGE_NOT_FOUND",
			"This change is not in the item's history."
		);
	}
	const fields = (change.changes ?? []).filter((entry) =>
		STAFF_ITEM_FIELD_KEYS.includes(entry.field as StaffItemFieldKey)
	);
	if (!REVERTABLE.includes(change.action) || fields.length === 0) {
		throw new StaffItemError(
			409,
			"CHANGE_NOT_REVERTABLE",
			"Only edits can be undone. Use Restore for a retired item."
		);
	}
	const dailyDeal = change.dailyDeal === true;
	const values = Object.fromEntries(
		fields.map((entry) => [
			entry.field,
			dailyDeal && entry.field === "sale" ? 0 : entry.before,
		])
	) as Partial<StaffItemValues>;
	const expected = Object.fromEntries(
		fields.map((entry) => [entry.field, entry.after])
	) as Partial<StaffItemValues>;
	return applyEdit(
		actor,
		id,
		{ expected, flags, spec: undefined, values },
		{ action: "revert", dailyDeal, revertOf: change._id }
	);
}

export interface CreateOptions {
	/**
	 * Runs in the item's transaction after the item and its history row are
	 * written (the workshop link: check the submission, accept it). A throw
	 * aborts the whole create.
	 */
	inTransaction?: (session: Session) => Promise<void>;
	/**
	 * Join the caller's transaction. The caller then clears the item caches
	 * (`invalidateItemCaches`) once it is committed.
	 */
	session?: Session;
	/** Workshop submission the item is made from (unique per submission). */
	submissionId?: string;
}

/**
 * The values of a new item, complete and checked, with nothing saved: the
 * create's first step, and the check of an item staff vote on first.
 */
export function checkNewStaffItem(
	actor: Pick<ItemActor, "isRoot">,
	input: StaffItemSaveInput
) {
	const { flags, spec, values } = splitInput(input);
	const after: StaffItemValues = { ...STAFF_ITEM_DEFAULTS, ...values };
	const changes = diffStaffItem(STAFF_ITEM_DEFAULTS, after);
	assertSpecKind(spec, after);
	const { reason } = checkEdit({
		after,
		before: STAFF_ITEM_DEFAULTS,
		changes,
		creating: true,
		flags,
		isRoot: actor.isRoot,
		owned: NO_COPIES,
	});
	return { after, changes, reason };
}

/** POST /items: a new definition. No legacy id; the game uses its `_id`. */
export async function createStaffItem(
	actor: ItemActor,
	input: StaffItemSaveInput,
	{ inTransaction, session: joined, submissionId }: CreateOptions = {}
): Promise<SavedItem> {
	const { after, changes, reason } = checkNewStaffItem(actor, input);
	const create = async (session: Session) => {
		await assertNotCommunityWords(after, changes, session);
		const doc = new StoreItemModel(after);
		await assertMayCostGems({ _id: doc._id }, after, changes, session);
		await doc.save({ session });
		await recordChange(session, actor, {
			action: "create",
			changes,
			item: { _id: doc._id, name: doc.name, quality: doc.quality },
			owned: NO_COPIES,
			reason,
			submissionId: submissionId
				? new mongoose.Types.ObjectId(submissionId)
				: undefined,
		});
		await inTransaction?.(session);
		return doc.toObject();
	};
	const created = await (joined
		? create(joined)
		: withTransaction(create)
	).catch((error: unknown) => {
		// The unique index on item_changes.submissionId: one item per submission.
		if (submissionId && isDuplicateKeyError(error)) {
			throw new StaffItemError(
				409,
				"SUBMISSION_ALREADY_USED",
				"An item was already made from this workshop submission."
			);
		}
		throw error;
	});
	if (!joined) {
		invalidateItemCaches();
	}
	return {
		changes,
		item: toStaffItemRecord(created as unknown as StaffItemDoc),
	};
}

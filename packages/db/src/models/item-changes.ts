// Work package: inventory (staff Item Editor).
//
// StoreItemChange (collection `item_changes`): one row per staff change to a
// store item definition (create, edit, retire, restore, duplicate, revert,
// bulk), with the stored value of every changed field before and after, the
// reason and the number of copies players held. It is the item's history in
// the editor and what a revert reads; the same change is also written to the
// staff log (ServerLog) as one text line, in the same transaction.
//
// Append only: rows are inserted and never changed. The hooks below refuse
// every Mongoose update and delete. New collection, no legacy table.
import { type InferSchemaType, Schema } from "mongoose";

import { defineModel } from "../lib/model";

const { Mixed, ObjectId } = Schema.Types;

export const STORE_ITEM_CHANGE_ACTIONS = [
	"create",
	"edit",
	"retire",
	"restore",
	"duplicate",
	"revert",
	"bulk",
] as const;
export type StoreItemChangeAction = (typeof STORE_ITEM_CHANGE_ACTIONS)[number];

const storeItemChangeSchema = new Schema(
	{
		action: {
			enum: STORE_ITEM_CHANGE_ACTIONS,
			required: true,
			type: String,
		},
		actorId: { ref: "User", required: true, type: ObjectId },
		/** Display name of the staff member at the time. */
		actorName: { default: "", type: String },
		/** `{ field, before, after }` per changed field (stored values). */
		changes: {
			default: [],
			type: [
				{
					_id: false,
					after: { type: Mixed },
					before: { type: Mixed },
					field: { required: true, type: String },
				},
			],
		},
		/** The `sale` before this change was the item's daily deal, not a sale of staff. */
		dailyDeal: { type: Boolean },
		itemId: { ref: "StoreItem", required: true, type: ObjectId },
		/** Copies players held when the change was made (backpacks, games, market). */
		ownedCopies: { default: 0, type: Number },
		/** Players who held those copies in their backpacks. */
		ownedPlayers: { default: 0, type: Number },
		reason: { default: "", type: String },
		/** The change this one undid (action "revert"). */
		revertOf: { ref: "StoreItemChange", type: ObjectId },
		/** The item this one was copied from (action "duplicate"). */
		sourceItemId: { ref: "StoreItem", type: ObjectId },
		/** Workshop submission the item was made from (action "create"). */
		submissionId: { ref: "WorkshopSubmission", type: ObjectId },
	},
	{
		collection: "item_changes",
		timestamps: { createdAt: true, updatedAt: false },
		versionKey: false,
	}
);
// An item's history, newest first.
storeItemChangeSchema.index({ itemId: 1, _id: -1 });
// One item per workshop submission: a second create from it is refused.
storeItemChangeSchema.index(
	{ submissionId: 1 },
	{
		partialFilterExpression: { submissionId: { $type: "objectId" } },
		unique: true,
	}
);

export const ITEM_CHANGES_APPEND_ONLY =
	"item_changes is append only: rows are never updated or deleted";

const refuse = () => {
	throw new Error(ITEM_CHANGES_APPEND_ONLY);
};
storeItemChangeSchema.pre(
	[
		"updateOne",
		"updateMany",
		"findOneAndUpdate",
		"replaceOne",
		"findOneAndReplace",
		"deleteOne",
		"deleteMany",
		"findOneAndDelete",
	],
	refuse
);
storeItemChangeSchema.pre(
	"deleteOne",
	{ document: true, query: false },
	refuse
);
storeItemChangeSchema.pre("save", function refuseResave() {
	if (!this.isNew) {
		refuse();
	}
});

export const StoreItemChangeModel = defineModel(
	"StoreItemChange",
	storeItemChangeSchema
);
export type StoreItemChange = InferSchemaType<typeof storeItemChangeSchema>;

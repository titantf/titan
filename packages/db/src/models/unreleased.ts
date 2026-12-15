// Work package: updates (unreleased features and items)
//
// The old site's list of announced but unreleased features and items
// (unreleased.titan.tf, legacy table `unreleased`, 35 rows): a name, a short
// alias, a free-text start and end ("Q3 2020", "TBA"), the description and
// whether it was released after all. Filled once from the migration's
// archive (`legacy_unreleased`) by apps/server services/updates/
// legacy-unreleased.ts; the description is kept in the site's rich text
// format, like the old blog posts in `updates`, so it renders through the
// same safe path.
import { UPDATE_BODY_FORMAT } from "@hype/contracts/updates-limits";
import { type InferSchemaType, Schema } from "mongoose";

import { defineModel } from "../lib/model";

const unreleasedEntrySchema = new Schema(
	{
		/** Description in the site's rich text format (may be empty). */
		body: {
			required: true,
			type: new Schema(
				{
					format: { default: UPDATE_BODY_FORMAT, type: String },
					text: { default: "", type: String },
				},
				{ _id: false }
			),
		},
		/** Legacy `end`, as the old page showed it ("" = none). */
		endLabel: { default: "", type: String },
		/** Legacy `unreleased.id`, the import key (absent on hype's own rows). */
		legacyId: { type: Number },
		name: { required: true, trim: true, type: String },
		/** Legacy `released`: it shipped after all. */
		released: { default: false, type: Boolean },
		/** Lower-case words of the legacy alias, else of the name; unique. */
		slug: { required: true, type: String },
		/** Legacy `start`, as the old page showed it ("" = none). */
		startLabel: { default: "", type: String },
	},
	{ collection: "unreleased_entries", timestamps: true, versionKey: false }
);
unreleasedEntrySchema.index({ slug: 1 }, { unique: true });
// The import key: re-runs update the same row.
unreleasedEntrySchema.index(
	{ legacyId: 1 },
	{ partialFilterExpression: { legacyId: { $type: "number" } }, unique: true }
);

export const UnreleasedEntryModel = defineModel(
	"UnreleasedEntry",
	unreleasedEntrySchema
);
export type UnreleasedEntryDoc = InferSchemaType<typeof unreleasedEntrySchema>;

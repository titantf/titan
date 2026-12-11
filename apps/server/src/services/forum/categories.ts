// Forum categories (tags): admin management. Legacy had no UI for this
// (rows were edited in the DB); the port adds admin-only CRUD. Every change
// is written to the staff log when the acting staff member is given.
import type {
	StaffCategoryOrderResult,
	StaffForumCategory,
} from "@hype/contracts/staff-content";
import { ForumCategoryModel, ForumTagModel, ForumThreadModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import type { StaffActor } from "../admin/logs";
import { logStaffAction } from "../admin/logs";
import { ForumError } from "./errors";
import type { ObjectId } from "./mongo";
import { Types } from "./mongo";
import type { CategoryDoc, CategoryDto } from "./shared";
import { findCategory, isObjectIdString, toCategoryDto } from "./shared";

export interface CategoryInput {
	color?: string;
	description?: string;
	icon?: string;
	name: string;
	priority?: number;
}

const label = (c: { _id: unknown; name: string }) =>
	`forum category "${c.name}" (${String(c._id)})`;

export async function createCategory(
	input: CategoryInput,
	staff?: StaffActor
): Promise<CategoryDto> {
	const doc = await ForumCategoryModel.create(input);
	if (staff) {
		await logStaffAction(staff, `created ${label(doc)}`);
	}
	return toCategoryDto(doc.toObject() as CategoryDoc);
}

const EDITABLE = ["name", "color", "description", "icon", "priority"] as const;

/** `name: "Old" -> "New", color: ff0000 -> 00ff00` for the fields that changed. */
function describeChanges(before: CategoryDoc, after: CategoryDoc): string {
	const show = (value: unknown) =>
		typeof value === "string" ? `"${value}"` : String(value ?? "");
	const changes = EDITABLE.filter(
		(key) => (before[key] ?? "") !== (after[key] ?? "")
	).map((key) => `${key}: ${show(before[key])} -> ${show(after[key])}`);
	return changes.length > 0 ? changes.join(", ") : "no change";
}

export async function updateCategory(
	param: string,
	input: Partial<CategoryInput>,
	staff?: StaffActor
): Promise<CategoryDto> {
	const category = await findCategory(param);
	const updated = await ForumCategoryModel.findByIdAndUpdate(
		category._id,
		{ $set: input },
		{ returnDocument: "after" }
	).lean<CategoryDoc>();
	if (!updated) {
		throw new ForumError(404, "CATEGORY_NOT_FOUND", "Unknown category.");
	}
	if (staff) {
		await logStaffAction(
			staff,
			`edited ${label(category)} (${describeChanges(category, updated)})`
		);
	}
	return toCategoryDto(updated);
}

/** Deletes the category and untags its threads. */
export async function deleteCategory(
	param: string,
	staff?: StaffActor
): Promise<{ ok: true }> {
	const category = await findCategory(param);
	await withTransaction(async (session) => {
		const untagged = await ForumTagModel.deleteMany(
			{ categoryId: category._id },
			{ session }
		);
		await ForumThreadModel.updateMany(
			{ tagIds: category._id },
			{ $pull: { tagIds: category._id } },
			{ session }
		);
		await ForumCategoryModel.deleteOne({ _id: category._id }, { session });
		if (staff) {
			await logStaffAction(
				staff,
				`deleted ${label(category)}, taken off ${untagged.deletedCount} threads`,
				{ session }
			);
		}
	});
	return { ok: true };
}

/* ------------------------------ staff console ----------------------------- */

/** Categories in display order with the number of threads that carry each. */
export async function listStaffCategories(): Promise<StaffForumCategory[]> {
	const [docs, counts] = await Promise.all([
		ForumCategoryModel.find()
			.sort({ priority: 1, name: 1 })
			.lean<CategoryDoc[]>(),
		ForumTagModel.aggregate<{ _id: ObjectId; n: number }>([
			{ $group: { _id: "$categoryId", n: { $sum: 1 } } },
		]),
	]);
	const byId = new Map(counts.map((c) => [String(c._id), c.n]));
	return docs.map((doc) => ({
		...toCategoryDto(doc),
		threadCount: byId.get(String(doc._id)) ?? 0,
	}));
}

/** Most categories one reorder may list (the forum has a few dozen). */
export const REORDER_MAX = 500;

/**
 * Save a new display order: `ids` must name every category exactly once (a
 * list made from a stale page is refused with 409 CATEGORY_LIST_CHANGED).
 * `priority` becomes the position in the list.
 */
export async function reorderCategories(
	ids: string[],
	staff: StaffActor
): Promise<StaffCategoryOrderResult> {
	const unique = [...new Set(ids)];
	if (unique.length !== ids.length || !unique.every(isObjectIdString)) {
		throw new ForumError(400, "INVALID_ORDER", "Each category once, by id.");
	}
	const stale = () =>
		new ForumError(
			409,
			"CATEGORY_LIST_CHANGED",
			"The category list changed. Reload and try again."
		);
	await withTransaction(async (session) => {
		const docs = await ForumCategoryModel.find()
			.sort({ priority: 1, name: 1 })
			.select({ name: 1 })
			.session(session)
			.lean<{ _id: ObjectId; name: string }[]>();
		const names = new Map(docs.map((d) => [String(d._id), d.name]));
		if (docs.length !== unique.length || !unique.every((id) => names.has(id))) {
			throw stale();
		}
		await ForumCategoryModel.bulkWrite(
			unique.map((id, priority) => ({
				updateOne: {
					filter: { _id: new Types.ObjectId(id) },
					update: { $set: { priority } },
				},
			})),
			{ session }
		);
		const order = (list: string[]) =>
			list.map((id) => names.get(id) ?? id).join(", ");
		await logStaffAction(
			staff,
			`reordered forum categories (${order(docs.map((d) => String(d._id)))} -> ${order(unique)})`,
			{ session }
		);
	});
	return { ids: unique };
}

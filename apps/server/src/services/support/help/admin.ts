// Help center staff tooling: review queue (external/admin/help.php) and topics.

import { HelpArticleModel, HelpCategoryModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import type { StaffActor } from "../../admin/logs";
import { logStaffAction } from "../../admin/logs";
import { renderContentMarkdown } from "../../core/format";
import { supportNotFound } from "../errors";
import type { ObjectIdType } from "../mongo";
import { loadPeople, personOrUnknown } from "../people";
import type { ArticleListDoc } from "./shared";
import {
	categoryNames,
	ARTICLE_LIST_FIELDS as LIST_FIELDS,
	toCard,
} from "./shared";

export async function reviewQueue(filterUserId?: string) {
	const names = await categoryNames();
	const fields = { ...LIST_FIELDS, authorId: 1 } as const;
	type Row = ArticleListDoc & { authorId: ObjectIdType };
	let pending: Row[];
	let rejected: Row[] = [];
	if (filterUserId) {
		pending = await HelpArticleModel.find(
			{ authorId: filterUserId, status: { $ne: "rejected" } },
			fields
		)
			.sort({ status: 1, editedAt: -1 })
			.limit(200)
			.lean<Row[]>();
	} else {
		[pending, rejected] = await Promise.all([
			HelpArticleModel.find({ status: "pending" }, fields)
				.sort({ editedAt: -1 })
				.limit(200)
				.lean<Row[]>(),
			HelpArticleModel.find({ status: "rejected" }, fields)
				.sort({ editedAt: -1 })
				.limit(100)
				.lean<Row[]>(),
		]);
	}
	const people = await loadPeople(
		[...pending, ...rejected].map((a) => a.authorId)
	);
	const row = (a: Row) => ({
		...toCard(a, names),
		author: personOrUnknown(people, a.authorId),
		html: renderContentMarkdown(a.content),
	});
	return { pending: pending.map(row), rejected: rejected.map(row) };
}

/* ------------------------------- categories ------------------------------- */

export async function createCategory(input: {
	name: string;
	description?: string;
	priority?: number;
}) {
	const doc = await HelpCategoryModel.create({
		description: input.description ?? "",
		name: input.name,
		priority: input.priority ?? 0,
	});
	return { id: String(doc._id) };
}

export async function updateCategory(
	id: string,
	input: { name?: string; description?: string; priority?: number }
) {
	const res = await HelpCategoryModel.updateOne({ _id: id }, { $set: input });
	if (res.matchedCount === 0) {
		throw supportNotFound("Topic not found.");
	}
	return { id };
}

/** Delete a topic; its articles move to General. */
export async function deleteCategory(
	id: string,
	audit?: { actor: StaffActor; reason: string }
) {
	await withTransaction(async (session) => {
		const category = await HelpCategoryModel.findOneAndDelete(
			{ _id: id },
			{ projection: { name: 1 }, session }
		).lean();
		if (!category) {
			throw supportNotFound("Topic not found.");
		}
		const moved = await HelpArticleModel.updateMany(
			{ categoryId: id },
			{ $set: { categoryId: null } },
			{ session, timestamps: false }
		);
		if (audit) {
			await logStaffAction(
				audit.actor,
				`deleted help topic "${category.name}" (${id}, ${moved.modifiedCount} articles uncategorised) (${audit.reason})`,
				{ session }
			);
		}
	});
	return { id };
}

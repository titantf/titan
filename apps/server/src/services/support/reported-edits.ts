// Whether the author changed what a report is about: the report's page shows
// the text as it is now, so staff must know that it may have said more.
import type { ReportedItem } from "@hype/contracts/admin-reports";
import type { EditTarget } from "@hype/contracts/revisions";
import { RevisionModel } from "@hype/db";

/** Whose edit history an item has; a guestbook post is kept as a post. */
const EDIT_TARGET: Record<
	NonNullable<ReportedItem["staffKind"]>,
	EditTarget
> = {
	comment: "comment",
	post: "post",
	reply: "reply",
	thread: "thread",
	wall: "post",
};

/** The item with the time of its last edit, a quick fix included. */
export async function withLastEdit(item: ReportedItem): Promise<ReportedItem> {
	if (!item.staffKind) {
		return item;
	}
	const last = await RevisionModel.findOne(
		{ targetId: item.id, targetType: EDIT_TARGET[item.staffKind] },
		{ createdAt: 1 }
	)
		.sort({ createdAt: -1, _id: -1 })
		.lean<{ createdAt: Date }>();
	return last ? { ...item, editedAt: last.createdAt.toISOString() } : item;
}

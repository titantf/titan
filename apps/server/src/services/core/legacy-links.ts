// Legacy numeric ids in old links (Discord announcements, bookmarks, forum
// posts): titan.tf/posts/123, /events/45, /votes/6, /workshop/7. The new pages
// are keyed by ObjectId, so the web resolves the legacy id here and redirects.
import {
	EventModel,
	PostModel,
	VoteModel,
	WorkshopSubmissionModel,
} from "@hype/db";

export const LEGACY_LINK_KINDS = ["event", "post", "vote", "workshop"] as const;
export type LegacyLinkKind = (typeof LEGACY_LINK_KINDS)[number];

const lookups: Record<
	LegacyLinkKind,
	(legacyId: number) => Promise<{ _id: unknown } | null>
> = {
	event: (legacyId) => EventModel.findOne({ legacyId }, { _id: 1 }).lean(),
	post: (legacyId) => PostModel.findOne({ legacyId }, { _id: 1 }).lean(),
	vote: (legacyId) => VoteModel.findOne({ legacyId }, { _id: 1 }).lean(),
	workshop: (legacyId) =>
		WorkshopSubmissionModel.findOne({ legacyId }, { _id: 1 }).lean(),
};

/** ObjectId (string) of the document imported with this legacy id, or null. */
export async function resolveLegacyLink(
	kind: LegacyLinkKind,
	legacyId: number
): Promise<string | null> {
	const doc = await lookups[kind](legacyId);
	return doc ? String(doc._id) : null;
}

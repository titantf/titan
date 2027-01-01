// The rows of the tag manager: what is typed, what a save sends, and how the
// list is read.
import type { Category } from "@/components/forum/types";
import { api } from "@/lib/api-client";
import { changedFields } from "@/lib/changed-fields";

import { cleanColor } from "./category-form";

export interface TagDraft {
	color: string;
	description: string;
	name: string;
	/** As typed: a number would put a 0 in an emptied field, and eat a minus. */
	priority: string;
}

export const toDraft = (c: Partial<Category>): TagDraft => ({
	color: c.color ?? "",
	description:
		c.description && c.description !== "No description." ? c.description : "",
	name: c.name ?? "",
	priority: String(c.priority ?? 0),
});

export const tagBody = (d: TagDraft) => ({
	color: cleanColor(d.color),
	description: d.description,
	name: d.name,
	priority: Number(d.priority) || 0,
});

export type TagBody = ReturnType<typeof tagBody>;

/** What a save of `tag` sends: only what was changed in the row. */
export const tagChanges = (
	draft: TagDraft,
	tag: Partial<Category>
): Partial<TagBody> => changedFields(tagBody(draft), tagBody(toDraft(tag)));

/** The browser may keep the public list for a minute: staff read past that. */
export const readTags = () =>
	api.get<{ items: Category[] }>("/api/forum/categories", undefined, {
		cache: "reload",
	});

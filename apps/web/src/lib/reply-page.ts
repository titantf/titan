// A comment's own page (#1416), read on the server.
import { redirect } from "next/navigation";
import { cache } from "react";
import { commentHref } from "@/components/social/post-href";
import type { ReplyThread } from "@/components/social/types";
import { apiGetOrNull } from "@/lib/api";

const OBJECT_ID_RE = /^[a-f0-9]{24}$/iu;

/** The comment with what it answers and its replies; null without one. */
export const loadReply = cache((id: string) =>
	OBJECT_ID_RE.test(id)
		? apiGetOrNull<ReplyThread>(`/api/social/comments/${id}`)
		: Promise.resolve(null)
);

/** A post address with a comment's id goes to that comment's page. */
export async function redirectReply(id: string) {
	const data = await loadReply(id);
	if (data) {
		redirect(commentHref(data.comment.id));
	}
}

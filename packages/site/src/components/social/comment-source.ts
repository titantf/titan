/*
 * What differs between a comment on a post and a reply in the forum: where it
 * is saved and what its page is. Everything drawn is the same (#1416, #224).
 */
import type { Route } from "next";
import type { ComponentType } from "react";
import { api } from "@/lib/api-client";
import { PostBody } from "./photo-stack/post-body";
import { commentHref } from "./post-href";
import type { FeedComment } from "./types";

export interface CommentSource {
	/** The API address of one: its like and its removal are under it. */
	address: (id: string) => string;
	/** Its words. */
	Body: ComponentType<{
		className?: string;
		html: string;
		textClassName?: string;
	}>;
	/** What its words are edited in, when that is not a post's editor. */
	Editor?: ComponentType<{
		"aria-label": string;
		autoFocus?: boolean;
		maxLength: number;
		onChange: (value: string) => void;
		value: string;
	}>;
	/** Its name in the edit history. */
	edits: "comment" | "reply";
	/** Its own page. */
	href: (id: string) => Route;
	/** The longest text an edit may have. */
	maxLength: number;
	/** Its name in a report. */
	report: "comment" | "forum_comment";
	/** Saves new words and answers with how it reads now. */
	saveEdit: (id: string, content: string) => Promise<FeedComment>;
	/** Where it is removed from ("the post"). */
	under: string;
}

const address = (id: string) => `/api/social/comments/${id}`;

export const COMMENT_MAX_LENGTH = 2000;

export const SOCIAL_COMMENTS: CommentSource = {
	address,
	Body: PostBody,
	edits: "comment",
	href: commentHref,
	maxLength: COMMENT_MAX_LENGTH,
	report: "comment",
	saveEdit: async (id, content) => {
		const saved = await api.patch<{ comment: FeedComment }>(address(id), {
			content,
		});
		return saved.comment;
	},
	under: "the post",
};

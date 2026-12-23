// A forum reply as the site's one comment row draws it (#224): the forum's
// data in a comment's shape, and where a reply is saved.
import { htmlToPlainText } from "@hype/contracts/html-text";
import { cn } from "@hype/ui/lib/utils";
import type { ComponentProps } from "react";
import type { CommentSource } from "@/components/social/comment-source";
import type { AuthorSummary, FeedComment } from "@/components/social/types";
import { api } from "@/lib/api-client";
import { ForumMarkdown } from "./forum-markdown";
import { MarkdownEditor } from "./markdown-editor";
import { replyHref } from "./reply-href";
import type { CommentItem, ForumAuthor, ForumBadge } from "./types";

export const REPLY_MAX_LENGTH = 10_000;

const BADGE_LABEL: Record<ForumBadge, string> = {
	admin: "Admin",
	mod: "Moderator",
	plus: "Titan+",
	root: "Admin",
};

/** Their level is not in the forum's data: rows read it by SteamID. */
export function replyAuthor({ badge, ...author }: ForumAuthor): AuthorSummary {
	return {
		...author,
		badge: badge ? { kind: badge, label: BADGE_LABEL[badge] } : null,
		legacyId: null,
		level: 0,
		plus: badge === "plus",
		role: badge && badge !== "plus" ? badge : "user",
		username: null,
	};
}

export function replyComment(
	reply: CommentItem,
	threadId: string,
	signedIn: boolean
): FeedComment {
	return {
		author: replyAuthor(reply.author),
		byPostAuthor: Boolean(reply.byThreadAuthor),
		canDelete: reply.canDelete,
		canEdit: reply.canEdit,
		canReport: signedIn && !reply.canDelete,
		createdAt: reply.createdAt,
		editedAt: reply.editedAt,
		fold: reply.fold,
		html: reply.html,
		id: reply.id,
		inReplyTo: reply.inReplyTo,
		likeCount: reply.likes,
		liked: reply.liked,
		likedByPostAuthor: Boolean(reply.likedByThreadAuthor),
		// Its markup comes only with the right to edit it.
		message: reply.message ?? htmlToPlainText(reply.html),
		postId: threadId,
		replyTo: reply.parentId,
	};
}

function ReplyBody({
	className,
	html,
	textClassName,
}: ComponentProps<CommentSource["Body"]>) {
	return (
		// Selected words in here can be quoted (quote-selection.tsx).
		<div data-reply-words="">
			<ForumMarkdown className={cn(className, textClassName)} html={html} />
		</div>
	);
}

function ReplyEditor(
	props: ComponentProps<NonNullable<CommentSource["Editor"]>>
) {
	return <MarkdownEditor minRows={4} {...props} />;
}

const address = (id: string) => `/api/forum/comments/${id}`;

/** The replies of one thread. */
export const replySource = (threadId: string): CommentSource => ({
	address,
	Body: ReplyBody,
	Editor: ReplyEditor,
	edits: "reply",
	href: (id) => replyHref(threadId, id),
	maxLength: REPLY_MAX_LENGTH,
	report: "forum_comment",
	saveEdit: async (id, content) => {
		const saved = await api.patch<{ comment: CommentItem }>(address(id), {
			content,
		});
		return replyComment(saved.comment, threadId, true);
	},
	under: "the thread",
});
